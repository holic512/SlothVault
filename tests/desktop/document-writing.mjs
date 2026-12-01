import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {access, mkdtemp, rm} from 'node:fs/promises'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import test from 'node:test'
import {chromium, expect} from '@playwright/test'

// Unlike visual snapshots, this test writes data. Never use a running development server or its credentials.
test('desktop writing: native import, table navigation, revision discard and component history', {timeout: 90_000}, async (t) => {
    const entry = resolve('.next/standalone/server.js')
    await access(entry)
    const socket = createServer().listen(0, '127.0.0.1')
    await once(socket, 'listening')
    const {port} = socket.address()
    await new Promise(resolve => socket.close(resolve))
    const baseURL = `http://localhost:${port}`
    const root = await mkdtemp(join(tmpdir(), 'slothvault-editor-test-'))
    const server = spawn(process.execPath, [entry], {
        env: {PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot,
            PORT: String(port), HOSTNAME: '127.0.0.1', APP_DATA_PATH: root, UPLOAD_STORAGE_PATH: join(root, 'uploads')},
        stdio: ['ignore', 'ignore', 'inherit'],
    })
    const exited = once(server, 'exit')
    let browser
    t.after(async () => {
        try { await browser?.close() } finally {
            server.kill()
            await exited
            await rm(root, {recursive: true, force: true})
        }
    })
    browser = await chromium.launch({executablePath: chromium.executablePath()})
    const context = await browser.newContext({baseURL, viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'})
    await context.route(url => url.origin !== baseURL, route => route.abort())
    async function api(path, data) {
        const r = await context.request.fetch(path, {method: data ? 'POST' : 'GET', data, headers: {Origin: baseURL}})
        assert.ok(r.ok(), `${r.status()} ${path}`)
        const body = await r.json()
        assert.equal(body.code, 0, path)
        return body.data
    }
    await expect.poll(() => context.request.get('/api/install/status').then(r => r.ok(), () => false), {timeout: 15_000}).toBe(true)
    assert.equal((await api('/api/install/status')).status, 'UNCONFIGURED')
    await api('/api/install/initialize', {provider: 'sqlite', config: {}})
    const username = 'desktop-writer', password = randomBytes(24).toString('hex')
    await api('/api/install/admin', {username, password})
    await api('/api/auth/login', {identifier: username, password})
    const project = await api('/api/admin/mm/project', {projectName: 'Desk'})
    const version = await api('/api/admin/mm/projectVersion', {projectId: project.id, version: '1.0'})
    const category = await api('/api/admin/mm/category', {projectVersionId: version.id, categoryName: 'Guide'})
    const note = await api('/api/admin/mm/note', {categoryId: category.id, noteTitle: 'Writing'})
    const content = {version: 1, type: 'doc', content: [{type: 'paragraph'}]}
    const first = await api('/api/admin/mm/noteContent', {noteInfoId: note.id, versionNote: 'Author copy', content})
    await api('/api/admin/mm/noteContent', {noteInfoId: note.id, versionNote: 'Review copy', content})
    const read = async () => (await api(`/api/admin/mm/noteContent?noteInfoId=${note.id}`)).list.find(r => r.id === first.id).content
    const page = await context.newPage()
    const editor = page.getByRole('textbox', {name: 'Document editor'}), versions = page.getByRole('button', {name: /^Body version:/})
    const history = page.getByRole('dialog', {name: 'Body version', exact: true})
    const guard = page.getByRole('dialog').filter({hasText: 'Current version has unsaved changes'})
    await page.goto(`/admin/mm/notes/${note.id}/content`, {waitUntil: 'domcontentloaded'})
    await editor.click()
    const picker = page.waitForEvent('filechooser')
    await page.getByRole('button', {name: 'Insert', exact: true}).click()
    const search = page.getByRole('combobox', {name: 'Search insert commands…'})
    await search.fill('Markdown file')
    await search.press('Enter')
    await (await picker).setFiles({name: 'guide.md', mimeType: 'text/markdown', buffer: Buffer.from('# 写作 Guide\n\n| A | B |\n|---|---|\n| 一 | 二 |')})
    await expect(editor.locator('h1')).toHaveText('写作 Guide')
    await editor.locator('th').first().click()
    const cellAtCaret = () => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('td,th')?.textContent)
    for (const [key, text] of [['Tab', 'B'], ['Tab', '一'], ['Shift+Tab', 'B']]) {
        await page.keyboard.press(key)
        await expect.poll(cellAtCaret).toBe(text)
    }
    await page.keyboard.press('ControlOrMeta+s')
    await expect.poll(async () => (await read()).content.map(n => n.type)).toEqual(['heading', 'table'])
    const baseline = await read()
    await expect(page.getByRole('button', {name: 'Save', exact: true})).toBeDisabled()
    let writes = 0
    page.on('request', r => { if (r.method() === 'PUT' && r.url().endsWith(`/noteContent/${first.id}`)) writes++ })
    await page.clock.install()
    await editor.locator('h1').click()
    await page.keyboard.press('End')
    await page.keyboard.insertText(' 待放弃')
    await versions.click()
    await history.getByRole('button', {name: /Review copy/}).click()
    await expect(guard).toBeVisible()
    await page.clock.fastForward(4500)
    await page.keyboard.press('ControlOrMeta+s')
    await guard.getByRole('button', {name: 'Discard', exact: true}).click()
    await expect(versions).toContainText('Review copy')
    assert.deepEqual(await read(), baseline)
    assert.equal(writes, 0)
    await versions.click()
    await history.getByRole('button', {name: /Author copy/}).click()
    await expect(editor.locator('h1')).toHaveText('写作 Guide')
    await editor.locator('h1').click()
    await page.keyboard.press('End')
    await page.keyboard.insertText(' 保留')
    await versions.click()
    await history.getByRole('button', {name: /Review copy/}).click()
    await guard.getByRole('button', {name: 'Cancel', exact: true}).click()
    await expect(guard).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(history).toHaveCount(0)
    await page.clock.fastForward(4500)
    await expect.poll(async () => (await read()).content[0].content[0].text).toBe('写作 Guide 保留')

    await editor.locator('h1').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    const chart = editor.locator('[data-document-block="echarts"]')
    const dialog = page.getByRole('dialog', {name: 'ECharts', exact: true})
    for (const action of ['Cancel', 'Apply']) {
        await page.keyboard.type('/')
        await search.fill('ECharts')
        await search.press('Enter')
        await dialog.getByLabel('Title', {exact: true}).fill('课程分布')
        await dialog.getByRole('spinbutton', {name: 'Value 1', exact: true}).fill('64')
        await expect(dialog.locator('[data-chart-ready="true"] svg')).toBeVisible()
        await dialog.getByRole('button', {name: action, exact: true}).click()
        await expect(dialog).toHaveCount(0)
        await expect(editor).toBeFocused()
        await expect(chart).toHaveCount(action === 'Apply' ? 1 : 0)
    }
    await page.keyboard.press('ControlOrMeta+z')
    await expect(chart).toHaveCount(0)
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(chart.locator('[data-chart-ready="true"] svg')).toBeVisible()
})
