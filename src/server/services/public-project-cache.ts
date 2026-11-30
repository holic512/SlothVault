/**
 * @file public-project-cache.ts
 * @project SlothVault
 * @module Public Project Data Cache
 * @description Adds a short shared Next.js Data Cache in front of published project reads used by Server Components.
 * @logic Cache only public introductions and navigation for one minute; resolve document authorization and bodies per request so request-rendered pages avoid repeated ORM work while administrative publication changes become visible promptly.
 * @dependencies next/cache, public-projects service
 * @index_tags nextjs, data-cache, public-project, reading, revalidate
 * @author holic512
 */
import 'server-only'
import type {AccessViewer} from '@/lib/content-access'

import {revalidateTag, unstable_cache} from 'next/cache'

import {
    findPublicProjectHome,
    getProjectMenu,
    getProjectNote,
    getProjectSidebar,
    getProjectVersions,
    getPublicProject,
    listPublicProjects,
} from '@/server/services/public-projects'

const PUBLIC_CONTENT_REVALIDATE_SECONDS = 60
export const PUBLIC_PROJECTS_CACHE_TAG = 'public-projects'

export function publicProjectCacheTag(projectId: number) {
    return `public-project:${projectId}`
}

export async function invalidatePublicProjectCache(projectId?: number) {
    revalidateTag(PUBLIC_PROJECTS_CACHE_TAG, {expire: 0})
    if (projectId !== undefined) revalidateTag(publicProjectCacheTag(projectId), {expire: 0})
}

function iso(value: Date) {
    return value.toISOString()
}

export function getCachedPublicProjectList() {
    return unstable_cache(
        async () => {
            const projects = await listPublicProjects()
            return projects.map((project) => ({...project, updatedAt: iso(project.updatedAt)}))
        },
        ['manifest-v4-public-project-list'],
        {revalidate: PUBLIC_CONTENT_REVALIDATE_SECONDS, tags: [PUBLIC_PROJECTS_CACHE_TAG]},
    )()
}

export function getCachedProjectShell(projectId: number) {
    return unstable_cache(
        async () => {
            const [project, versions, menus] = await Promise.all([
                getPublicProject(projectId),
                getProjectVersions(projectId),
                getProjectMenu(projectId),
            ])
            return {
                project: {...project, updatedAt: iso(project.updatedAt)},
                versions: versions.map((version) => ({
                    ...version,
                    releaseId: version.releaseId!,
                    releaseHash: version.releaseHash!,
                    manifestVersion: version.manifestVersion!,
                    publishedAt: iso(version.publishedAt!),
                })),
                menus,
            }
        },
        ['manifest-v4-public-project-shell', String(projectId)],
        {
            revalidate: PUBLIC_CONTENT_REVALIDATE_SECONDS,
            tags: [PUBLIC_PROJECTS_CACHE_TAG, publicProjectCacheTag(projectId)],
        },
    )()
}

export function getCachedProjectHome(projectId: number) {
    return unstable_cache(
        async () => {
            const home = await findPublicProjectHome(projectId)
            return home ? {...home, updatedAt: iso(home.updatedAt)} : null
        },
        ['document-v1-public-project-home', String(projectId)],
        {
            revalidate: PUBLIC_CONTENT_REVALIDATE_SECONDS,
            tags: [PUBLIC_PROJECTS_CACHE_TAG, publicProjectCacheTag(projectId)],
        },
    )()
}

export function getCachedProjectVersions(projectId: number) {
    return unstable_cache(
        async () => {
            const versions = await getProjectVersions(projectId)
            return versions.map((version) => ({
                ...version,
                releaseId: version.releaseId!,
                releaseHash: version.releaseHash!,
                manifestVersion: version.manifestVersion!,
                publishedAt: iso(version.publishedAt!),
            }))
        },
        ['manifest-v4-public-project-versions', String(projectId)],
        {
            revalidate: PUBLIC_CONTENT_REVALIDATE_SECONDS,
            tags: [PUBLIC_PROJECTS_CACHE_TAG, publicProjectCacheTag(projectId)],
        },
    )()
}

export function getCachedProjectSidebar(projectId: number, versionId: number) {
    return unstable_cache(
        () => getProjectSidebar(projectId, versionId),
        ['manifest-v4-public-project-sidebar', String(projectId), String(versionId)],
        {
            revalidate: PUBLIC_CONTENT_REVALIDATE_SECONDS,
            tags: [PUBLIC_PROJECTS_CACHE_TAG, publicProjectCacheTag(projectId)],
        },
    )()
}

export async function getCachedProjectNote(projectId: number, versionId: number, noteId: number, viewer: AccessViewer = null) {
    // Protected bodies and viewer decisions are never placed in the shared Data Cache.
    const note = await getProjectNote(projectId, versionId, noteId, viewer)
    return {
        ...note,
        updatedAt: iso(note.updatedAt),
    }
}
