/**
 * @file component-views.ts
 * @project SlothVault
 * @module Document editor component views
 * @description Keeps editable container children in ProseMirror and renders only leaf previews outside it.
 * @logic Component controls are non-editable siblings, never mouse handlers on the writing surface.
 * @dependencies ProseMirror, document registry
 * @index_tags document,editor,nodeviews,selection
 * @author holic512
 */
import type {NodeViewConstructor} from 'prosemirror-view'
import {TextSelection} from 'prosemirror-state'
import {effects, type EffectId} from '../core'
import {presentAttrs} from './schema'
import type {DocumentController} from './controller'

export type ObjectType = EffectId | 'markdownFragment'
export type ViewLabels = {
    editor: string
    placeholder: string
    task: string
    edit: string
    names: Record<ObjectType, string>
}

let nextEditor = 0
export function componentViews(controller: DocumentController, labels: ViewLabels) {
    const views: Record<string, NodeViewConstructor> = {}
    views.listItem = (node, view, getPos) => {
        const dom = document.createElement('li')
        if (typeof node.attrs.checked !== 'boolean') return {dom, contentDOM: dom}
        const box = document.createElement('input'),
            body = document.createElement('div')
        box.type = 'checkbox'
        box.checked = node.attrs.checked
        box.contentEditable = 'false'
        box.setAttribute('aria-label', labels.task)
        dom.className = 'document-task'
        dom.append(box, body)
        box.onmousedown = (e) => e.preventDefault()
        box.onchange = () => {
            const pos = getPos()
            if (pos !== undefined && !controller.readOnly)
                view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, {checked: box.checked}))
        }
        return {
            dom,
            contentDOM: body,
            stopEvent: (e) => e.target === box,
            update(next) {
                if (next.type !== node.type || typeof next.attrs.checked !== 'boolean') return false
                box.checked = next.attrs.checked
                return true
            },
        }
    }
    const scope = ++nextEditor
    let sequence = 0
    for (const type of [...Object.keys(effects), 'markdownFragment'] as ObjectType[]) {
        views[type] = (initial, view, getPos) => {
            let node = initial
            const dom = document.createElement('div'),
                bar = document.createElement('div'),
                button = document.createElement('button')
            const caption = document.createElement('span'),
                id = ++sequence
            dom.className = 'document-component'
            dom.dataset.documentBlock = type
            bar.className = 'document-component-controls'
            bar.contentEditable = 'false'
            button.type = 'button'
            button.textContent = labels.edit
            button.setAttribute('aria-label', `${labels.edit} · ${labels.names[type]}`)
            button.onmousedown = (e) => e.preventDefault()
            button.onclick = () => {
                const pos = getPos()
                if (pos !== undefined && !controller.readOnly) controller.openObject?.(type, pos)
            }
            bar.append(caption, button)
            dom.append(bar)
            const body = document.createElement('div')
            dom.append(body)
            const contentDOM = node.isLeaf ? undefined : body
            const nav = type === 'tabs' ? document.createElement('div') : null
            if (nav) {
                nav.className = 'document-tab-nav'
                nav.contentEditable = 'false'
                nav.setAttribute('role', 'tablist')
                dom.insertBefore(nav, body)
            }
            const prefix = `sv-editor-${scope}-${id}`
            let active = 0
            function showTab(i: number, focus: boolean) {
                active = i
                Array.from(body.children).forEach((panel, j) => {
                    const element = panel as HTMLElement
                    element.hidden = j !== i
                    element.id = `${prefix}-panel-${j}`
                    element.setAttribute('role', 'tabpanel')
                    element.setAttribute('aria-labelledby', `${prefix}-tab-${j}`)
                })
                Array.from(nav!.children).forEach((tab, j) => {
                    tab.setAttribute('aria-selected', String(j === i))
                    ;(tab as HTMLElement).tabIndex = j === i ? 0 : -1
                })
                const pos = getPos()
                if (focus && pos !== undefined) {
                    let start = pos + 1
                    for (let j = 0; j < i; j++) start += node.child(j).nodeSize
                    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(start + 1))))
                    view.focus()
                }
            }
            function paint() {
                if (!contentDOM) {
                    dom.contentEditable = 'false'
                    caption.textContent = ''
                    controller.portals.set(id, {id, element: body, node: {type, attrs: presentAttrs(node.attrs)}})
                } else {
                    dom.dataset.documentContainer = type
                    body.className = `document-container-body document-container-${type}`
                    if (type === 'callout')
                        body.classList.add('sloth-callout', `sloth-callout-${node.attrs.tone || 'note'}`)
                    else if (type === 'steps' || type === 'timeline') body.classList.add(`sloth-${type}`)
                    caption.textContent = String(node.attrs.title || labels.names[type])
                    dom.dataset.tone = String(node.attrs.tone || '')
                    if (type === 'columns')
                        body.style.setProperty('--sv-document-columns', String(node.attrs.count || 2))
                    if (nav) {
                        nav.replaceChildren()
                        active = Math.min(active, node.childCount - 1)
                        node.forEach((tab, _, i) => {
                            const b = document.createElement('button')
                            b.type = 'button'
                            b.textContent = String(tab.attrs.title)
                            b.setAttribute('role', 'tab')
                            b.id = `${prefix}-tab-${i}`
                            b.setAttribute('aria-controls', `${prefix}-panel-${i}`)
                            b.onclick = () => showTab(i, true)
                            b.onmousedown = (e) => e.preventDefault()
                            b.onkeydown = (e) => {
                                const next =
                                    e.key === 'ArrowRight'
                                        ? (i + 1) % node.childCount
                                        : e.key === 'ArrowLeft'
                                          ? (i + node.childCount - 1) % node.childCount
                                          : -1
                                if (next >= 0) {
                                    e.preventDefault()
                                    showTab(next, true)
                                }
                            }
                            nav.append(b)
                        })
                        queueMicrotask(() => {
                            if (dom.isConnected) showTab(active, false)
                        })
                    }
                }
            }
            paint()
            return {
                dom,
                contentDOM,
                update(next) {
                    if (next.type !== node.type) return false
                    const repaint =
                        !node.sameMarkup(next) ||
                        Boolean(
                            nav &&
                            (node.childCount !== next.childCount ||
                                next.content.content.some((c, i) => c.attrs.title !== node.child(i).attrs.title)),
                        )
                    node = next
                    if (repaint) paint()
                    return true
                },
                stopEvent: (e) => bar.contains(e.target as Node) || Boolean(nav?.contains(e.target as Node)),
                ignoreMutation: (m) =>
                    m.type === 'selection'
                        ? !contentDOM
                        : !contentDOM ||
                          !contentDOM.contains(m.target) ||
                          (nav !== null && m.type === 'attributes' && m.target.parentNode === contentDOM),
                destroy: () => {
                    controller.portals.delete(id)
                },
            }
        }
    }
    return views
}
