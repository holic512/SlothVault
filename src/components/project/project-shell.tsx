'use client'

/**
 * @file project-shell.tsx
 * @project SlothVault
 * @module Public Project Shell
 * @description Provides the public article-collection layout and interactive navigation around server-rendered reading routes.
 * @logic Render localized navigation and server-rendered reading content with an optional filing footer, and handle version switching, version-bound credential actions and mobile menus, or pin administrator preview navigation to a version.
 * @dependencies Ant Design, Next navigation, next-intl, project context, navigation-shell, project-navigation
 * @index_tags project-layout,public-reading,navigation,server-data,web2
 * @author holic512
 */
import {type ReactNode, useRef, useState} from 'react'

import {Button, Drawer, Dropdown, Select} from 'antd'
import {ChevronDown, Library, Menu} from 'lucide-react'
import Link from 'next/link'
import {usePathname, useRouter} from 'next/navigation'
import {useTranslations} from 'next-intl'

import {type ProjectMenu, type ProjectVersion, type PublicProject,} from '@/components/project/project-context'
import {ProjectCredentialMenu} from './project-credential-menu'
import {ProjectMenuIcon} from './project-menu-icon'
import {NavigationShell} from '@/components/shell/navigation-shell'
import {ThemeControls} from '@/components/theme/theme-controls'
import {AccountNav} from '@/components/auth/account-nav'
import projectStyles from '@/styles/modules/project.module.css'
import {contextualFileUrl, managedUploadPath} from '@/lib/managed-file-paths'
import {getBuiltinProjectNavigation, isBuiltinProjectNavigationActive} from '@/lib/project-navigation'

export function ProjectShell({
                                 projectId,
                                 project,
                                 versions,
                                 menus,
                                 children,
                                 footer,
                                 previewBase,
                                 previewVersion,
                             }: {
    projectId: string
    project: PublicProject
    versions: ProjectVersion[]
    menus: ProjectMenu[]
    children: ReactNode
    footer?: ReactNode
    previewBase?: string
    previewVersion?: { id: string; version: string; publishedAt: string | null }
}) {
    const pathname = usePathname()
    const router = useRouter()

    return (
        <div className={`${projectStyles.root} project-page`}>
            <ProjectNavigation
                project={project}
                previewBase={previewBase}
                previewVersion={previewVersion}
                projectId={projectId}
                versions={versions}
                menus={menus}
                pathname={pathname}
                onVersionChange={(value) => router.push(`/project/${projectId}/v/${value}/docs`)}
            />
            {children}
            {footer}
        </div>
    )
}

function ProjectNavigation({
                               project,
                               projectId,
                               versions,
                               menus,
                               pathname,
                               onVersionChange,
                               previewBase,
                               previewVersion,
                           }: {
    project: PublicProject
    projectId: string
    versions: ProjectVersion[]
    menus: ProjectMenu[]
    pathname: string
    onVersionChange: (value: string) => void
    previewBase?: string
    previewVersion?: { id: string; version: string; publishedAt: string | null }
}) {
    const [mobileOpen, setMobileOpen] = useState(false)
    const afterMobileClose = useRef<(() => void) | null>(null)
    const viewMobileCredential = () => new Promise<void>((resolve) => {
        afterMobileClose.current = resolve
        setMobileOpen(false)
    })
    const t = useTranslations('ProjectNavigation')
    const builtinLinks = getBuiltinProjectNavigation(projectId).map(entry => ({
        ...entry,
        href: previewBase ? `${previewBase}${entry.path}` : entry.href
    }))
    const isActive = (key: 'home' | 'docs') => previewBase
        ? (key === 'home' ? pathname === `${previewBase}/home` : pathname.startsWith(`${previewBase}/docs`))
        : isBuiltinProjectNavigationActive(key, projectId, pathname)
    const docsActive = isActive('docs')
    const versionMatch = pathname.match(/\/v\/([^/]+)/)
    const currentVersion = versionMatch?.[1]
    const selectedVersion = previewBase ? previewVersion : versions.find(version => version.id === currentVersion)
    const credentialVersion = docsActive && selectedVersion?.publishedAt ? selectedVersion.id : null
    const resolveUrl = (url: string | null) => {
        if (!url) return `/project/${projectId}/home`
        if (managedUploadPath(url)) return contextualFileUrl(url, project.id, true)!
        return url.startsWith('/project/') || url.startsWith('/preview/') || url.startsWith('/articles/') ? url : url.startsWith('/') ? `/project/${projectId}${url}` : url
    }

    return (
        <>
            <NavigationShell
                kind="project"
                brand={
                    <Link href={previewBase ? `${previewBase}/home` : `/project/${projectId}/home`}
                          className="project-brand-lockup">
                        {project.avatar ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={project.avatar} alt=""/>
                        ) : (
                            <span>{project.projectName.charAt(0)}</span>
                        )}
                        <strong>{project.projectName}</strong>
                    </Link>
                }
                links={
                    <>
                        {builtinLinks.map((entry) => {
                            const active = isActive(entry.key)
                            return (
                                <Link key={entry.key} className={active ? 'is-active' : ''}
                                      aria-current={active ? 'page' : undefined} href={entry.href}>
                                    <ProjectMenuIcon icon={entry.key === 'home' ? 'home' : 'book-open'}/>
                                    {t(entry.translationKey)}
                                </Link>
                            )
                        })}
                        {menus.map((menu) =>
                            menu.children.length ? (
                                <Dropdown
                                    key={menu.key}
                                    menu={{
                                        items: menu.children.map((child) => ({
                                            key: child.key,
                                            icon: <ProjectMenuIcon {...child} />,
                                            label: child.isExternal ? (
                                                <a href={contextualFileUrl(child.url ?? undefined, project.id, true) || '#'}
                                                   target="_blank" rel="noreferrer">{child.label}</a>
                                            ) : (
                                                <Link href={resolveUrl(child.url)}>{child.label}</Link>
                                            ),
                                        })),
                                    }}
                                >
                                    <Button type="text" icon={<ProjectMenuIcon {...menu} />}>{menu.label}<ChevronDown
                                        size={13}/></Button>
                                </Dropdown>
                            ) : menu.isExternal ? (
                                <a key={menu.key}
                                   href={contextualFileUrl(menu.url ?? undefined, project.id, true) || '#'}
                                   target="_blank" rel="noreferrer"><ProjectMenuIcon {...menu} />{menu.label}</a>
                            ) : (
                                <Link key={menu.key}
                                      href={resolveUrl(menu.url)}><ProjectMenuIcon {...menu} />{menu.label}</Link>
                            ),
                        )}
                    </>
                }
                actions={
                    <>
                        {docsActive && versions.length ? (
                            <Select
                                className="project-version-select"
                                aria-label={t('version')}
                                value={currentVersion || versions[0]?.id}
                                options={versions.map((version) => ({label: version.version, value: version.id}))}
                                onChange={onVersionChange}
                                suffixIcon={<ChevronDown size={13}/>}
                            />
                        ) : null}
                        {previewBase && docsActive && previewVersion ?
                            <span className="project-preview-version">{previewVersion.version}</span> : null}
                        {credentialVersion ? <ProjectCredentialMenu key={credentialVersion} projectId={projectId}
                                                                    versionId={credentialVersion}
                                                                    preview={Boolean(previewBase)}/> : null}
                        <Button className="project-nav-library" aria-label={t('library')} icon={<Library size={16}/>}
                                href="/project/projectList"/>
                        <AccountNav compact/>
                        <ThemeControls/>
                        <Button
                            className="navigation-menu project-nav-menu"
                            aria-label={t('openMenu')}
                            icon={<Menu size={17}/>}
                            onClick={() => setMobileOpen(true)}
                        />
                    </>
                }
            />
            <Drawer
                className="mobile-nav-drawer project-mobile-drawer"
                title={project.projectName}
                placement="right"
                size={340}
                open={mobileOpen}
                afterOpenChange={(visible) => {
                    if (!visible) {
                        afterMobileClose.current?.();
                        afterMobileClose.current = null
                    }
                }}
                onClose={() => setMobileOpen(false)}
            >
                <nav className="mobile-nav-links" aria-label={t('mobileNavigation')}>
                    {builtinLinks.map((entry) => {
                        const active = isActive(entry.key)
                        return (
                            <Link key={entry.key} className={active ? 'is-active' : ''}
                                  aria-current={active ? 'page' : undefined} href={entry.href}
                                  onClick={() => setMobileOpen(false)}>
                                <ProjectMenuIcon icon={entry.key === 'home' ? 'home' : 'book-open'}/>
                                {t(entry.translationKey)}
                            </Link>
                        )
                    })}
                    <div className="project-mobile-version-actions">
                        {docsActive && versions.length ? (
                            <Select
                                className="project-mobile-version-select"
                                aria-label={t('version')}
                                value={currentVersion || versions[0]?.id}
                                options={versions.map((version) => ({label: version.version, value: version.id}))}
                                onChange={(value) => {
                                    onVersionChange(value)
                                    setMobileOpen(false)
                                }}
                                suffixIcon={<ChevronDown size={13}/>}
                            />
                        ) : null}
                        {previewBase && docsActive && previewVersion ? <span>{previewVersion.version}</span> : null}
                        {credentialVersion ? <ProjectCredentialMenu key={credentialVersion} projectId={projectId}
                                                                    versionId={credentialVersion}
                                                                    preview={Boolean(previewBase)} mobile
                                                                    onView={viewMobileCredential}/> : null}
                    </div>
                    {menus.flatMap((menu) =>
                        menu.children.length
                            ? menu.children.map((child) =>
                                child.isExternal ? (
                                    <a key={child.key}
                                       href={contextualFileUrl(child.url ?? undefined, project.id, true) || '#'}
                                       target="_blank" rel="noreferrer" onClick={() => setMobileOpen(false)}>
                                        <ProjectMenuIcon {...child} />{child.label}
                                    </a>
                                ) : (
                                    <Link key={child.key} href={resolveUrl(child.url)} onClick={() => setMobileOpen(false)}>
                                        <ProjectMenuIcon {...child} />{child.label}
                                    </Link>
                                ),
                            )
                            : menu.isExternal
                                ? [
                                    <a key={menu.key}
                                       href={contextualFileUrl(menu.url ?? undefined, project.id, true) || '#'}
                                       target="_blank" rel="noreferrer" onClick={() => setMobileOpen(false)}>
                                        <ProjectMenuIcon {...menu} />{menu.label}
                                    </a>,
                                ]
                                : [
                                    <Link key={menu.key} href={resolveUrl(menu.url)} onClick={() => setMobileOpen(false)}>
                                        <ProjectMenuIcon {...menu} />{menu.label}
                                    </Link>,
                                ],
                    )}
                </nav>
            </Drawer>
        </>
    )
}
