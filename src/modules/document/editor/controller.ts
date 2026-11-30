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
import {type Command, EditorState, NodeSelection} from 'prosemirror-state'
import {EditorView} from 'prosemirror-view'
import {Fragment, Slice} from 'prosemirror-model'
import {baseKeymap, setBlockType, toggleMark, wrapIn} from 'prosemirror-commands'
import {history, redo, undo} from 'prosemirror-history'
import {keymap} from 'prosemirror-keymap'
import {liftListItem, sinkListItem, splitListItem, wrapInList} from 'prosemirror-schema-list'
import {InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule} from 'prosemirror-inputrules'
import {type DocNode, documentSchema, type DocumentV1, type EffectId, effects} from '../core'
import {urlSchema} from '../core/registry'
import {fromMarkdown} from '../interop/markdown'
import {editorSchema as schema, presentAttrs, toDocument} from './schema'

const N = schema.nodes, M = schema.marks
const rules = inputRules({
    rules: [textblockTypeInputRule(/^(#{1,6}) $/, N.heading, m => ({level: m[1].length})), textblockTypeInputRule(/^```([\w-]*) $/, N.codeBlock, m => ({language: m[1] || null})), wrappingInputRule(/^> $/, N.blockquote), wrappingInputRule(/^[-+*] $/, N.bulletList), wrappingInputRule(/^(\d+)\. $/, N.orderedList, m => ({start: +m[1]})), ...[[/\*\*([^*]+)\*\*$/, M.bold], [/_([^_]+)_$/, M.italic], [/`([^`]+)`$/, M.code], [/~~([^~]+)~~$/, M.strike]].map(entry => {
        const [pattern, mark] = entry as [RegExp, typeof M.bold];
        return new InputRule(pattern, (s, m, start, end) => s.tr.replaceWith(start, end, schema.text(m[1], [mark.create()])))
    })]
})
const plugins = [rules, history(), keymap({
    'Mod-z': undo,
    'Mod-y': redo,
    'Shift-Mod-z': redo,
    'Mod-b': toggleMark(M.bold),
    'Mod-i': toggleMark(M.italic),
    Backspace: undoInputRule,
    Enter: splitListItem(N.listItem),
    Tab: sinkListItem(N.listItem),
    'Shift-Tab': liftListItem(N.listItem),
    'Shift-Enter': (s, d) => {
        d?.(s.tr.replaceSelectionWith(N.hardBreak.create()));
        return true
    }
}), keymap(baseKeymap)]
export type Portal = { element: HTMLElement; node: DocNode; id: number }

export class DocumentController {
    view?: EditorView
    readonly portals = new Map<number, Portal>()
    readOnly = false
    onChange?: (doc: DocumentV1) => void
    onInvalid?: (message: string) => void
    private listeners = new Set<() => void>()
    private revision = 0
    private sequence = 0

    subscribe = (fn: () => void) => {
        this.listeners.add(fn);
        return () => {
            this.listeners.delete(fn)
        }
    }
    snapshot = () => this.revision

    attach(element: HTMLElement, value: DocumentV1, label: string) {
        const nodeViews: NonNullable<ConstructorParameters<typeof EditorView>[1]['nodeViews']> = {}
        for (const name of [...Object.keys(effects).filter(id => !effects[id as EffectId].content), 'markdownFragment']) nodeViews[name] = (node, view, getPos) => {
            const dom = document.createElement('div'), id = ++this.sequence
            dom.contentEditable = 'false';
            dom.className = 'document-object';
            dom.dataset.documentBlock = name
            dom.addEventListener('mousedown', e => {
                const pos = getPos();
                if (pos !== undefined && !this.readOnly) {
                    e.preventDefault();
                    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
                    view.focus()
                }
            })
            this.portals.set(id, {
                id,
                element: dom,
                node: {type: name as DocNode['type'], attrs: presentAttrs(node.attrs)}
            });
            return {
                dom, ignoreMutation: () => true, destroy: () => {
                    this.portals.delete(id)
                }
            }
        }
        this.view = new EditorView(element, {
            state: EditorState.create({schema, doc: schema.nodeFromJSON(value), plugins}),
            editable: () => !this.readOnly,
            attributes: {role: 'textbox', 'aria-multiline': 'true', 'aria-label': label},
            nodeViews,
            handlePaste: (view, event) => {
                const text = event.clipboardData?.getData('text/plain');
                if (!text || event.clipboardData?.getData('text/html') || view.state.selection.$from.parent.type === N.codeBlock) return false
                try {
                    const doc = schema.nodeFromJSON(fromMarkdown(text));
                    view.dispatch(view.state.tr.replaceSelection(doc.childCount === 1 && doc.firstChild?.type === N.paragraph ? Slice.maxOpen(doc.content) : new Slice(doc.content, 0, 0)).scrollIntoView())
                } catch (e) {
                    this.onInvalid?.(String(e))
                }
                ;
                return true
            },
            dispatchTransaction: tr => {
                const view = this.view;
                if (!view || tr.docChanged && this.readOnly) return
                let content: DocumentV1 | undefined
                if (tr.docChanged) {
                    content = toDocument(tr.doc);
                    const checked = documentSchema.safeParse(content);
                    if (!checked.success) {
                        this.onInvalid?.(checked.error.issues[0].message);
                        return
                    }
                }
                view.updateState(view.state.apply(tr));
                if (content) this.onChange?.(content);
                this.emit()
            }
        });
        this.emit()
    }

    detach() {
        this.view?.destroy();
        this.view = undefined;
        this.portals.clear()
    }

    getJSON() {
        return toDocument(this.view!.state.doc)
    }

    setJSON(value: unknown, external = false) {
        const doc = schema.nodeFromJSON(documentSchema.parse(value)), view = this.view;
        doc.check()
        if (!view || view.state.doc.eq(doc)) return
        if (external) {
            view.updateState(EditorState.create({schema, doc, plugins}));
            this.emit()
        } else if (!this.readOnly) view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content))
    }

    command(cmd: Command) {
        const view = this.view;
        if (view && !this.readOnly) {
            cmd(view.state, view.dispatch, view);
            view.focus()
        }
    }

    format(name: 'bold' | 'italic' | 'strike' | 'code') {
        this.command(toggleMark(M[name]))
    }

    heading(level: number) {
        this.command(level ? setBlockType(N.heading, {level}) : setBlockType(N.paragraph))
    }

    history(redoing: boolean) {
        this.command(redoing ? redo : undo)
    }

    link(href: string) {
        const url = urlSchema.parse(href)
        this.command((state, dispatch) => {
            const {from, to, empty} = state.selection, mark = M.link.create({href: url})
            dispatch?.(empty ? state.tr.replaceSelectionWith(schema.text(url, [mark]), false) : state.tr.addMark(from, to, mark))
            return true
        })
    }

    block(type: 'blockquote' | 'bulletList' | 'orderedList' | 'codeBlock' | 'horizontalRule' | 'table') {
        if (type === 'bulletList' || type === 'orderedList') this.command(wrapInList(N[type]))
        else if (type === 'blockquote') this.command(wrapIn(N.blockquote))
        else if (type === 'codeBlock') this.command(setBlockType(N.codeBlock))
        else if (type === 'table') this.insert([{
            type,
            content: [true, false].map(header => ({
                type: 'tableRow',
                content: Array.from({length: 2}, () => ({type: 'tableCell', attrs: {header}}))
            }))
        }])
        else this.insert([{type}])
    }

    insert(nodes: DocNode[]) {
        const view = this.view
        if (!view || this.readOnly || !nodes.length) return
        const slice = new Slice(Fragment.fromArray(nodes.map(n => schema.nodeFromJSON(n))), 0, 0)
        const {from, to} = view.state.selection, tr = view.state.tr.replaceSelection(slice)
        if (Object.hasOwn(effects, nodes[0].type)) {
            tr.doc.nodesBetween(tr.mapping.map(from, -1), tr.mapping.map(to, 1), (n, pos) => {
                if (n === slice.content.firstChild) tr.setSelection(NodeSelection.create(tr.doc, pos))
            })
        }
        view.dispatch(tr.scrollIntoView());
        view.focus()
    }

    insertEffect(type: EffectId, attrs = effects[type].example) {
        this.insert([{type, attrs, ...(effects[type].content ? {content: [{type: 'paragraph' as const}]} : {})}])
    }

    selected() {
        const selection = this.view?.state.selection;
        if (!selection) return null
        if (selection instanceof NodeSelection) return {node: selection.node, pos: selection.from}
        const $p = selection.$from;
        for (let d = $p.depth; d > 0; d--) if (Object.hasOwn(effects, $p.node(d).type.name)) return {
            node: $p.node(d),
            pos: $p.before(d)
        }
        return null
    }

    updateSelected(attrs: Record<string, unknown>) {
        const current = this.selected(), view = this.view;
        if (current && view && !this.readOnly) {
            const tr = view.state.tr.setNodeMarkup(current.pos, undefined, attrs);
            view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, current.pos)))
        }
    }

    action(kind: 'delete' | 'duplicate' | 'up' | 'down') {
        const current = this.selected(), view = this.view;
        if (!view || !current || this.readOnly) return
        const {node, pos} = current, end = pos + node.nodeSize, tr = view.state.tr, $p = tr.doc.resolve(pos)
        if (kind === 'delete') tr.delete(pos, end)
        else if (kind === 'duplicate') {
            tr.insert(end, node);
            tr.setSelection(NodeSelection.create(tr.doc, end))
        } else {
            const adjacent = kind === 'up' ? $p.nodeBefore : tr.doc.resolve(end).nodeAfter;
            if (!adjacent) return;
            const dest = kind === 'up' ? pos - adjacent.nodeSize : pos + adjacent.nodeSize;
            tr.delete(pos, end).insert(dest, node);
            tr.setSelection(NodeSelection.create(tr.doc, dest))
        }
        view.dispatch(tr.scrollIntoView())
    }

    private emit() {
        this.revision++;
        this.listeners.forEach(fn => fn())
    }
}
