/**
 * @file controller.ts
 * @project SlothVault
 * @module Bound document editor
 * @description Bind an editor view and a separate tool surface to one local document.
 * @logic Transactions drive history, selection, object edits and serialization; invalid inputs never replace live state.
 * @dependencies ProseMirror, document contract, Markdown importer
 * @index_tags editor,controller,setJSON,getJSON
 * @author holic512
 */
import {type Command, EditorState, Selection, TextSelection} from 'prosemirror-state'
import {EditorView} from 'prosemirror-view'
import {Fragment, Slice} from 'prosemirror-model'
import {baseKeymap, lift, setBlockType, toggleMark, wrapIn} from 'prosemirror-commands'
import {closeHistory, history, redo, undo} from 'prosemirror-history'
import {keymap} from 'prosemirror-keymap'
import {liftListItem, sinkListItem, splitListItem, wrapInList} from 'prosemirror-schema-list'
import {InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule} from 'prosemirror-inputrules'
import {type DocNode, documentSchema, type DocumentV1, type Attrs} from '../core'
import {urlSchema} from '../core/registry'
import {fromMarkdown} from '../interop/markdown'
import {editorSchema as schema, toDocument} from './schema'

import {componentViews, type ObjectType, type ViewLabels} from './component-views'

const N = schema.nodes,
    M = schema.marks
const rules = inputRules({
    rules: [
        textblockTypeInputRule(/^(#{1,6}) $/, N.heading, (m) => ({level: m[1].length})),
        textblockTypeInputRule(/^```([\w-]*) $/, N.codeBlock, (m) => ({language: m[1] || null})),
        wrappingInputRule(/^> $/, N.blockquote),
        wrappingInputRule(/^[-+*] $/, N.bulletList),
        wrappingInputRule(/^(\d+)\. $/, N.orderedList, (m) => ({start: +m[1]})),
        ...[
            [/\*\*([^*]+)\*\*$/, M.bold],
            [/_([^_]+)_$/, M.italic],
            [/`([^`]+)`$/, M.code],
            [/~~([^~]+)~~$/, M.strike],
        ].map((entry) => {
            const [pattern, mark] = entry as [RegExp, typeof M.bold]
            return new InputRule(pattern, (s, m, start, end) =>
                s.tr.replaceWith(start, end, schema.text(m[1], [mark.create()])),
            )
        }),
    ],
})
function tabKey(direction: 1 | -1): Command {
    const listCommand = direction === 1 ? sinkListItem(N.listItem) : liftListItem(N.listItem)
    return (state, dispatch, view) => {
        const {$head} = state.selection
        if ($head.parent.type !== N.tableCell) return listCommand(state, dispatch, view)
        const edge = direction === 1 ? $head.after() : $head.before()
        const next = Selection.findFrom(state.doc.resolve(edge), direction, true)
        // At either table edge, leave Tab to the browser rather than trapping focus or creating a row.
        if (!next || next.$head.parent.type !== N.tableCell || next.$head.start(-2) !== $head.start(-2)) return false
        dispatch?.(state.tr.setSelection(next).scrollIntoView())
        return true
    }
}
const plugins = [
    rules,
    history(),
    keymap({
        'Mod-z': undo,
        'Mod-y': redo,
        'Shift-Mod-z': redo,
        'Mod-b': toggleMark(M.bold),
        'Mod-i': toggleMark(M.italic),
        Backspace: undoInputRule,
        Enter: splitListItem(N.listItem),
        Tab: tabKey(1),
        'Shift-Tab': tabKey(-1),
        'Shift-Enter': (s, d) => {
            d?.(s.tr.replaceSelectionWith(N.hardBreak.create()))
            return true
        },
    }),
    keymap(baseKeymap),
]
export type Portal = {element: HTMLElement; node: DocNode; id: number}

export class DocumentController {
    view?: EditorView
    readonly portals = new Map<number, Portal>()
    readOnly = false
    private onChange?: (doc: DocumentV1) => void
    private onInvalid?: (message: string) => void
    private listeners = new Set<() => void>()
    private revision = 0
    openObject?: (type: ObjectType, pos: number) => void
    private openCommands?: () => void

    bindDocument(readOnly: boolean, onChange: (doc: DocumentV1) => void, onInvalid: (message: string) => void) {
        this.onChange = onChange
        this.onInvalid = onInvalid
        if (this.readOnly !== readOnly) {
            this.readOnly = readOnly
            this.view?.setProps({editable: () => !this.readOnly})
        }
    }

    bindCommands(open: () => void, edit: (type: ObjectType, pos: number) => void) {
        this.openCommands = open
        this.openObject = edit
        return () => {this.openCommands = undefined; this.openObject = undefined}
    }

    subscribe = (fn: () => void) => {
        this.listeners.add(fn)
        return () => {
            this.listeners.delete(fn)
        }
    }
    snapshot = () => this.revision

    attach(element: HTMLElement, value: DocumentV1, labels: ViewLabels) {
        this.view = new EditorView(element, {
            state: EditorState.create({schema, doc: schema.nodeFromJSON(value), plugins}),
            editable: () => !this.readOnly,
            attributes: {
                role: 'textbox',
                'aria-multiline': 'true',
                'aria-label': labels.editor,
                'aria-placeholder': labels.placeholder,
            },
            nodeViews: componentViews(this, labels),
            handleTextInput: (view, from, to, text) => {
                if (this.readOnly || view.composing || text !== '/' || from !== to || !this.openCommands) return false
                const parent = view.state.doc.resolve(from).parent
                if (parent.type !== N.paragraph || parent.content.size) return false
                this.openCommands()
                return true
            },
            handlePaste: (view, event) => {
                const clipboard = event.clipboardData
                if (!clipboard) return false
                const markdown = clipboard.getData('text/markdown'),
                    text = markdown || clipboard.getData('text/plain')
                if (!text) return false
                if (view.state.selection.$from.parent.type === N.codeBlock) {
                    view.dispatch(view.state.tr.insertText(text).scrollIntoView())
                    return true
                }
                const html = clipboard.getData('text/html')
                // Preserve rich copies (especially our own PM slices); a highlighted Markdown source still imports as Markdown.
                if (
                    !markdown &&
                    html &&
                    (html.includes('data-pm-slice') || !/^(?:#{1,6} |[-*+] |\d+\. |```|:{3,}\w|> )/m.test(text))
                )
                    return false
                try {
                    this.insertMarkdown(text)
                } catch (e) {
                    this.onInvalid?.(String(e))
                }
                return true
            },
            dispatchTransaction: (tr) => {
                const view = this.view
                if (!view || (tr.docChanged && this.readOnly)) return
                let content: DocumentV1 | undefined
                if (tr.docChanged) {
                    content = toDocument(tr.doc)
                    const checked = documentSchema.safeParse(content)
                    if (!checked.success) {
                        this.onInvalid?.(checked.error.issues[0].message)
                        return
                    }
                }
                view.updateState(view.state.apply(tr))
                if (content) this.onChange?.(content)
                this.emit()
            },
        })
        this.emit()
    }

    detach() {
        this.view?.destroy()
        this.view = undefined
        this.portals.clear()
    }

    getJSON() {
        return toDocument(this.view!.state.doc)
    }

    setJSON(value: unknown, external = false) {
        const doc = schema.nodeFromJSON(documentSchema.parse(value)),
            view = this.view
        doc.check()
        if (!view || view.state.doc.eq(doc)) return
        if (external) {
            view.updateState(EditorState.create({schema, doc, plugins}))
            this.emit()
        } else if (!this.readOnly)
            view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content))
    }

    command(cmd: Command) {
        const view = this.view
        if (view && !this.readOnly) {
            cmd(view.state, view.dispatch, view)
            view.focus()
        }
    }

    format(name: 'bold' | 'italic' | 'strike' | 'code') {
        this.command(toggleMark(M[name]))
    }

    heading(level: number) {
        if (!level && this.style() === 'blockquote') {
            this.command(lift)
            return
        }
        if (!level && ['orderedList', 'bulletList'].includes(this.style())) {
            this.command(liftListItem(N.listItem))
            return
        }
        this.command(level ? setBlockType(N.heading, {level}) : setBlockType(N.paragraph))
    }

    history(redoing: boolean) {
        this.command(redoing ? redo : undo)
    }

    link(href: string) {
        const url = urlSchema.parse(href)
        this.command((state, dispatch) => {
            const {$from, from, to, empty} = state.selection,
                existing = M.link.isInSet($from.marks())
            const mark = M.link.create({...existing?.attrs, href: url})
            if (empty && existing) {
                const parent = $from.parent
                let start = $from.index(),
                    end = start + 1
                while (start > 0 && existing.isInSet(parent.child(start - 1).marks)) start--
                while (end < parent.childCount && existing.isInSet(parent.child(end).marks)) end++
                dispatch?.(state.tr.addMark($from.posAtIndex(start), $from.posAtIndex(end), mark))
            } else
                dispatch?.(
                    empty
                        ? state.tr.replaceSelectionWith(schema.text(url, [mark]), false)
                        : state.tr.addMark(from, to, mark),
                )
            return true
        })
    }

    block(type: 'blockquote' | 'bulletList' | 'orderedList' | 'codeBlock' | 'horizontalRule' | 'table') {
        if (type === 'bulletList' || type === 'orderedList') {
            const selection = this.view?.state.selection
            if (!selection) return
            for (let depth = selection.$from.depth; depth > 0; depth--) {
                const parent = selection.$from.node(depth)
                if (parent.type !== N.bulletList && parent.type !== N.orderedList) continue
                if (parent.type === N[type]) this.command(liftListItem(N.listItem))
                else
                    this.command((state, dispatch) => {
                        dispatch?.(state.tr.setNodeMarkup(selection.$from.before(depth), N[type]))
                        return true
                    })
                return
            }
            this.command(wrapInList(N[type]))
        } else if (type === 'blockquote') this.command(this.style() === 'blockquote' ? lift : wrapIn(N.blockquote))
        else if (type === 'codeBlock') this.command(setBlockType(N.codeBlock))
        else if (type === 'table')
            this.insert([
                {
                    type,
                    content: [true, false].map((header) => ({
                        type: 'tableRow',
                        content: Array.from({length: 2}, () => ({type: 'tableCell', attrs: {header}})),
                    })),
                },
            ])
        else this.insert([{type}])
    }

    insert(nodes: DocNode[], inlineParagraph = false) {
        const view = this.view
        if (!view || this.readOnly || !nodes.length) return
        const fragment = Fragment.fromArray(nodes.map((n) => schema.nodeFromJSON(n)))
        const slice =
            inlineParagraph && fragment.childCount === 1 && fragment.firstChild!.type === N.paragraph
                ? Slice.maxOpen(fragment)
                : new Slice(fragment, 0, 0)
        const tr = closeHistory(view.state.tr).replaceSelection(slice)
        // An atom at the end needs a place to continue typing in the same undo step.
        if (tr.doc.lastChild?.isAtom && tr.selection.to >= tr.doc.content.size - tr.doc.lastChild.nodeSize) {
            const end = tr.doc.content.size
            tr.insert(end, N.paragraph.create()).setSelection(TextSelection.create(tr.doc, end + 1))
        }
        view.dispatch(tr.scrollIntoView())
        view.dispatch(closeHistory(view.state.tr))
        view.focus()
    }

    insertMarkdown(source: string) {
        this.insert(fromMarkdown(source).content, true)
    }

    applyObject(type: ObjectType, attrs: Attrs, content: DocNode[] | undefined, pos?: number) {
        const view = this.view
        if (!view || this.readOnly) return
        const data: DocNode = {type, attrs, ...(content ? {content} : {})}
        if (pos === undefined) {
            this.insert([data])
            return
        }
        const old = view.state.doc.nodeAt(pos)
        if (!old || old.type.name !== type) return
        const next = schema.nodeFromJSON(data)
        if (!old.eq(next)) {
            const tr = closeHistory(view.state.tr)
            if (type === 'tabs') {
                // Settings only rename or append tabs; keep selections inside the existing bodies mapped in place.
                old.forEach((tab, offset, i) => {
                    const title = next.child(i).attrs.title
                    if (title !== tab.attrs.title) tr.setNodeAttribute(pos + 1 + offset, 'title', title)
                })
                if (next.childCount > old.childCount)
                    tr.insert(pos + old.nodeSize - 1, next.content.cut(old.content.size))
            } else if (old.content.eq(next.content)) tr.setNodeMarkup(pos, undefined, attrs)
            else tr.replaceWith(pos, pos + old.nodeSize, next)
            view.dispatch(tr.scrollIntoView())
            view.dispatch(closeHistory(view.state.tr))
        }
        view.focus()
    }

    style() {
        const p = this.view?.state.selection.$from
        if (!p) return 'paragraph'
        if (p.parent.type === N.heading) return String(p.parent.attrs.level)
        for (let d = p.depth; d > 0; d--) {
            const name = p.node(d).type.name
            if (['codeBlock', 'blockquote', 'bulletList', 'orderedList'].includes(name)) return name
        }
        return 'paragraph'
    }

    marked(name: 'bold' | 'italic' | 'code' | 'link') {
        const s = this.view?.state
        return Boolean(
            s &&
            (s.selection.empty
                ? M[name].isInSet(s.storedMarks || s.selection.$from.marks())
                : s.doc.rangeHasMark(s.selection.from, s.selection.to, M[name])),
        )
    }

    private emit() {
        this.revision++
        this.listeners.forEach((fn) => fn())
    }
}
