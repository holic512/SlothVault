import {expect, it} from 'vitest'
import {history, redo, undo} from 'prosemirror-history'
import {EditorState, TextSelection, type Transaction} from 'prosemirror-state'
import type {EditorView} from 'prosemirror-view'
import {type DocumentV1} from '../core'
import {fromMarkdown} from '../interop/markdown'
import {DocumentController} from './controller'
import {editorSchema} from './schema'

// Drive the real editor state and history without requiring a browser's selection or layout engine.
function editing(doc: DocumentV1, anchor: number, head = anchor) {
    const node = editorSchema.nodeFromJSON(doc)
    let state = EditorState.create({doc: node, plugins: [history()], selection: TextSelection.create(node, anchor, head)})
    const controller = new DocumentController()
    const dispatch = (tr: Transaction) => {state = state.apply(tr)}
    controller.view = {get state() {return state}, dispatch, focus() {}} as EditorView
    return {controller, undo: () => undo(state, dispatch), redo: () => redo(state, dispatch)}
}

it('inserts Markdown at the text selection, leaving both sides and one undo step', () => {
    const initial = fromMarkdown('Before replace after')
    const {controller, undo, redo} = editing(initial, 8, 15)
    controller.insertMarkdown('# 中文\n\n- 内容')
    const inserted = controller.getJSON()
    expect(inserted.content.map(n => n.type)).toEqual(['paragraph', 'heading', 'bulletList', 'paragraph'])
    expect(inserted.content[0].content?.[0].text).toBe('Before ')
    expect(inserted.content.at(-1)?.content?.[0].text).toBe(' after')
    expect(undo()).toBe(true)
    expect(controller.getJSON()).toEqual(initial)
    expect(undo()).toBe(false)
    expect(redo()).toBe(true)
    expect(controller.getJSON()).toEqual(inserted)
})

it('renames and appends tabs without moving the writing selection or losing tab bodies', () => {
    const initial = fromMarkdown('::::tabs\n\n:::tab{title="One"}\n\n一段正文\n\n:::\n\n::::')
    const {controller, undo} = editing(initial, 6, 4)
    const tab = initial.content[0].content![0]
    controller.applyObject('tabs', {}, [
        {...tab, attrs: {title: '新标签'}},
        {type: 'tab', attrs: {title: 'Two'}, content: [{type: 'paragraph'}]},
    ], 0)
    expect(controller.getJSON().content[0].content?.map(n => n.attrs?.title)).toEqual(['新标签', 'Two'])
    expect(controller.view!.state.selection.anchor).toBe(6)
    expect(controller.view!.state.selection.head).toBe(4)
    expect(undo()).toBe(true)
    expect(controller.getJSON()).toEqual(initial)
    expect(undo()).toBe(false)
})
