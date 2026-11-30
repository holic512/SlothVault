import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

import {
    findMajorVersionBaseline,
    isApplicationChange,
    parseSemanticVersion,
    prepareModuleVersion,
    preparePackageVersion,
    prepareSkillVersion,
    releaseTagForVersion,
    releaseVersionForCommitCount,
    resolveReleaseIdentity,
} from './release-version.mjs'

describe('release version resolution', () => {
    it('parses only complete non-negative semantic versions', () => {
        expect(parseSemanticVersion('2.0.0')).toEqual({major: 2, minor: 0, patch: 0})
        expect(() => parseSemanticVersion('2.0')).toThrow('M.m.p')
        expect(() => parseSemanticVersion('02.0.0')).toThrow('M.m.p')
    })

    it('increments the patch through 20 and then rolls over the minor version', () => {
        expect(releaseVersionForCommitCount(2, 0)).toBe('2.0.0')
        expect(releaseVersionForCommitCount(2, 1)).toBe('2.0.1')
        expect(releaseVersionForCommitCount(2, 20)).toBe('2.0.20')
        expect(releaseVersionForCommitCount(2, 21)).toBe('2.1.0')
        expect(releaseVersionForCommitCount(2, 42)).toBe('2.2.0')
        expect(releaseVersionForCommitCount(2, 210_021)).toBe('2.10001.0')
    })

    it('uses only a plain semantic version in the release tag', () => {
        expect(releaseTagForVersion('2.2.13')).toBe('v2.2.13')
    })

    it('uses the commit that introduced the current major version as the reset point', () => {
        expect(findMajorVersionBaseline([
            {commit: 'v1', version: '1.0.0'},
            {commit: 'v1-dependency-update', version: '1.0.0'},
            {commit: 'v2', version: '2.0.0'},
            {commit: 'v2-dependency-update', version: '2.0.0'},
        ], 2)).toBe('v2')
    })

    it('does not count toolkit-only commits as application changes', () => {
        expect(isApplicationChange(['integrations/slothvault-runtime/lib/service.js'])).toBe(false)
        expect(isApplicationChange(['plugins/gift-cards/src/server.ts'])).toBe(false)
        expect(isApplicationChange(['plugins/catalog.json'])).toBe(true)
        expect(isApplicationChange(['plugins/sdk/src/protocol.ts'])).toBe(true)
        expect(isApplicationChange(['.github/workflows/release-toolkit.yml'])).toBe(false)
        expect(isApplicationChange(['integrations/slothvault-runtime/package.json', 'src/server/mcp/server.ts'])).toBe(true)
    })
})

describe('independent module version preparation', () => {
    const directories = []
    afterEach(() => {
        for (const directory of directories.splice(0)) rmSync(directory, {recursive: true, force: true})
    })

    function fixture(version = '1.2.0', module = 'skill') {
        const directory = mkdtempSync(join(tmpdir(), 'slothvault-skill-version-'))
        directories.push(directory)
        const root = pathToFileURL(`${directory}/`)
        const git = args => execFileSync('git', args, {cwd: directory, stdio: 'pipe'}).toString().trim()
        const write = (path, content) => {
            const target = join(directory, `integrations/${module}`, path)
            mkdirSync(join(target, '..'), {recursive: true})
            writeFileSync(target, content)
        }
        const read = path => readFileSync(join(directory, `integrations/${module}`, path), 'utf8')
        write('module.json', JSON.stringify({schema: 1, module, version, bridgeApiMajor: 1}) + '\n')
        if (module === 'skill') {
            write('slothvault-mcp/SKILL.md', `---\nname: slothvault-mcp\nmetadata:\n  version: "${version}"\n---\n\nUse uploaded files.\n`)
            write('slothvault-mcp/references/workflow.md', 'Upload before saving.\n')
        } else write('install.py', 'print("initial deployment")\n')
        write('CHANGELOG.md', `# Skill changes\n\n## ${version}\n\n- Initial release.\n`)
        write('README.md', `当前版本 **${version}**，发布标签 ${module}-v${version}。\n`)
        git(['init', '-q'])
        git(['config', 'user.name', 'Version Test'])
        git(['config', 'user.email', 'version-test@example.invalid'])
        git(['add', '.'])
        git(['commit', '-qm', 'Initial release'])
        git(['tag', `${module}-v${version}`])
        return {root, git, write, read}
    }

    it('prepares Deployment versions once, ignores documentation and validates unpublished subsequent commits', async () => {
        const f = fixture('1.1.0', 'deployment')
        f.write('README.md', 'Changed documentation only\n')
        expect((await prepareModuleVersion('deployment', {root: f.root})).version).toBe('1.1.0')
        f.write('install.py', 'print("changed deployment")\n')
        await expect(prepareModuleVersion('deployment', {
            root: f.root,
            check: true
        })).rejects.toThrow('without advancing')
        expect((await prepareModuleVersion('deployment', {root: f.root})).version).toBe('1.1.1')
        expect((await prepareModuleVersion('deployment', {root: f.root})).version).toBe('1.1.1')
        f.git(['add', '.'])
        f.git(['commit', '-qm', 'Prepared deployment update'])
        f.write('install.py', 'print("next deployment")\n')
        expect((await prepareModuleVersion('deployment', {root: f.root})).version).toBe('1.1.2')
        expect(f.read('CHANGELOG.md')).toContain('## 1.1.2')
        await expect(prepareModuleVersion('deployment', {
            root: f.root,
            check: true
        })).resolves.toMatchObject({version: '1.1.2'})
    })

    it('synchronizes embedded VERSION constants across standalone Deployment executables and validates mismatches', async () => {
        const f = fixture('1.1.0', 'deployment')
        f.write('menu.py', '#!/usr/bin/env python3\nVERSION = "1.1.0"\n')
        f.write('restart.py', '#!/usr/bin/env python3\nVERSION = "1.1.0"\n')
        expect((await prepareModuleVersion('deployment', {root: f.root})).version).toBe('1.1.1')
        expect(f.read('menu.py')).toContain('VERSION = "1.1.1"')
        expect(f.read('restart.py')).toContain('VERSION = "1.1.1"')
        await expect(prepareModuleVersion('deployment', {
            root: f.root,
            check: true
        })).resolves.toMatchObject({version: '1.1.1'})
        f.write('restart.py', '#!/usr/bin/env python3\nVERSION = "0.0.0"\n')
        await expect(prepareModuleVersion('deployment', {
            root: f.root,
            check: true
        })).rejects.toThrow('version does not match')
    })

    it('rejects Deployment rollback and excluded tests do not cause a release', async () => {
        const f = fixture('1.1.0', 'deployment')
        f.write('tests/extra.py', '# excluded\n')
        expect((await prepareModuleVersion('deployment', {root: f.root})).version).toBe('1.1.0')
        f.git(['tag', 'deployment-v1.2.0'])
        await expect(prepareModuleVersion('deployment', {root: f.root})).rejects.toThrow('older than deployment-v1.2.0')
    })

    it('synchronizes both application lockfile versions without changing dependency locks', async () => {
        const f = fixture()
        const packageJsonPath = new URL('package.json', f.root)
        const lockPath = new URL('package-lock.json', f.root)
        writeFileSync(packageJsonPath, JSON.stringify({version: '2.0.0'}))
        writeFileSync(lockPath, JSON.stringify({
            version: '2.0.0',
            packages: {'': {version: '2.0.0'}, 'node_modules/example': {version: '3.4.5', integrity: 'unchanged'}}
        }))
        f.git(['add', '.'])
        f.git(['commit', '-qm', 'Major application baseline'])
        writeFileSync(new URL('app.js', f.root), 'new application content\n')
        f.git(['add', '.'])
        expect((await preparePackageVersion({packageJsonPath, root: f.root})).version).toBe('2.0.1')
        const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
        expect(lock.version).toBe('2.0.1')
        expect(lock.packages[''].version).toBe('2.0.1')
        expect(lock.packages['node_modules/example']).toEqual({version: '3.4.5', integrity: 'unchanged'})
        expect((await preparePackageVersion({packageJsonPath, root: f.root})).version).toBe('2.0.1')
    })

    it('advances changed instructions and synchronizes package metadata once', async () => {
        const f = fixture()
        f.write('slothvault-mcp/references/workflow.md', 'Upload images and ZIP attachments before saving.\n')
        await expect(prepareSkillVersion({root: f.root, check: true})).rejects.toThrow('without advancing')
        expect(JSON.parse(f.read('module.json')).version).toBe('1.2.0')
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.1')
        expect(f.read('slothvault-mcp/SKILL.md')).toContain('version: "1.2.1"')
        expect(f.read('CHANGELOG.md')).toContain('## 1.2.1')
        expect(f.read('README.md')).toContain('skill-v1.2.1')
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.1')
        await expect(prepareSkillVersion({root: f.root, check: true})).resolves.toMatchObject({version: '1.2.1'})
    })

    it('does not advance for documentation, tests, or excluded cache files', async () => {
        const f = fixture()
        f.write('README.md', 'Changed installation explanation.\n')
        f.write('tests/new.test.py', 'test fixture\n')
        f.write('slothvault-mcp/.DS_Store', 'ignored\n')
        f.write('slothvault-mcp/__pycache__/check.pyc', 'ignored\n')
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.0')
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.0')
    })

    it('detects both untracked and staged package additions', async () => {
        for (const staged of [false, true]) {
            const f = fixture()
            f.write('slothvault-mcp/references/上传说明.md', 'New upload guidance.\n')
            if (staged) f.git(['add', '.'])
            expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.1')
        }
    })

    it('uses numeric release order and advances again after publishing', async () => {
        const f = fixture('1.2.10')
        f.git(['tag', 'skill-v1.2.9'])
        f.write('slothvault-mcp/references/workflow.md', 'Updated upload guidance.\n')
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.11')
        f.git(['add', '.'])
        f.git(['commit', '-qm', 'Release updated guidance'])
        f.git(['tag', 'skill-v1.2.11'])
        f.write('slothvault-mcp/references/workflow.md', 'Another upload improvement.\n')
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.12')
    })

    it('preserves an explicit higher version and fails a metadata mismatch without writing', async () => {
        const f = fixture()
        f.write('module.json', JSON.stringify({schema: 1, module: 'skill', version: '1.3.0', bridgeApiMajor: 1}) + '\n')
        await expect(prepareSkillVersion({root: f.root, check: true})).rejects.toThrow('metadata version')
        expect(f.read('slothvault-mcp/SKILL.md')).toContain('version: "1.2.0"')
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.3.0')
        await expect(prepareSkillVersion({root: f.root, check: true})).resolves.toMatchObject({version: '1.3.0'})
    })

    it('advances a subsequent content commit while the previous release is still pending', async () => {
        const f = fixture()
        f.write('slothvault-mcp/references/workflow.md', 'First improvement.\n')
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.1')
        f.git(['add', '.'])
        f.git(['commit', '-qm', 'First improvement, release pending'])
        f.write('slothvault-mcp/references/workflow.md', 'Second improvement.\n')
        await expect(prepareSkillVersion({root: f.root, check: true})).rejects.toThrow('without advancing')
        f.git(['add', '.'])
        f.git(['commit', '-qm', 'Forgot version advancement'])
        await expect(prepareSkillVersion({root: f.root, check: true})).rejects.toThrow('without advancing')
        // Preparation can also recover an already committed version omission without replaying content edits.
        expect((await prepareSkillVersion({root: f.root})).version).toBe('1.2.2')
    })

    it('rejects a version lower than the latest release', async () => {
        const f = fixture()
        f.git(['tag', 'skill-v1.3.0'])
        await expect(prepareSkillVersion({root: f.root})).rejects.toThrow('older than skill-v1.3.0')
        expect(JSON.parse(f.read('module.json')).version).toBe('1.2.0')
    })
})


describe('application versions with committed plugin delivery policies', () => {
    const directories = []
    beforeEach(() => {
        // CI's checkout SHA does not belong to these isolated fixture repositories.
        vi.stubEnv('GITHUB_SHA', 'f'.repeat(40))
    })
    afterEach(() => {
        vi.unstubAllEnvs()
        for (const directory of directories.splice(0)) rmSync(directory, {recursive: true, force: true})
    })

    function fixture() {
        const directory = mkdtempSync(join(tmpdir(), 'sv-plugin-app-version-'))
        directories.push(directory)
        const root = pathToFileURL(`${directory}/`)
        const git = args => execFileSync('git', args, {cwd: directory, stdio: 'pipe'}).toString().trim()
        const write = (path, data) => {
            mkdirSync(join(directory, path, '..'), {recursive: true});
            writeFileSync(join(directory, path), data)
        }
        const metadata = {version: '1.0.0'}
        const save = () => write('package.json', JSON.stringify(metadata))
        save()
        write('package-lock.json', JSON.stringify({version: '1.0.0', packages: {'': {version: '1.0.0'}}}))
        write('plugins/alpha/src/server.ts', 'initial source')
        git(['init', '-q', '-b', 'master']);
        git(['config', 'user.name', 'Version Test']);
        git(['config', 'user.email', 'version@example.invalid']);
        git(['config', 'commit.gpgsign', 'false'])
        const commit = () => {
            git(['add', '.']);
            git(['commit', '-qm', 'Version fixture']);
            return git(['rev-parse', 'HEAD'])
        }
        commit()
        return {root, directory, metadata, save, write, commit}
    }

    it('counts plugin source changes only under the policy of their own commit', async () => {
        const f = fixture()
        f.write('plugins/alpha/src/server.ts', 'legacy independent plugin change')
        f.commit()
        const options = {root: f.root, packageJsonPath: new URL('package.json', f.root), commit: 'HEAD'}
        expect((await resolveReleaseIdentity(options)).version).toBe('1.0.0')
        f.metadata.slothvaultRelease = {pluginAssets: true};
        f.save()
        expect((await preparePackageVersion(options)).version).toBe('1.0.1')
        f.commit()
        expect((await resolveReleaseIdentity(options)).version).toBe('1.0.1')
        f.write('plugins/alpha/src/server.ts', 'new application plugin payload')
        expect((await preparePackageVersion(options)).version).toBe('1.0.2')
        expect((await preparePackageVersion(options)).version).toBe('1.0.2')
        f.commit()
        expect((await resolveReleaseIdentity(options)).version).toBe('1.0.2')
    })
    it('rejects a committed plugin-only change without preparing the application version', async () => {
        const f = fixture()
        f.metadata.slothvaultRelease = {pluginAssets: true};
        f.save()
        const options = {root: f.root, packageJsonPath: new URL('package.json', f.root), commit: 'HEAD'}
        await preparePackageVersion(options);
        f.commit()
        f.write('plugins/alpha/src/server.ts', 'forgot the app version')
        f.commit()
        await expect(resolveReleaseIdentity(options)).rejects.toThrow('required release version 1.0.2')
    })
    it('includes package inputs but not plugin documentation under the new policy', () => {
        const options = {pluginAssets: true}
        for (const path of ['plugins/alpha/src/server.ts', 'plugins/alpha/plugin.json', 'plugins/alpha/plugin.build.json', 'plugins/alpha/package.json']) expect(isApplicationChange([path], options)).toBe(true)
        expect(isApplicationChange(['plugins/alpha/README.md'], options)).toBe(false)
        expect(isApplicationChange(['integrations/skill/module.json'], options)).toBe(false)
    })
})
