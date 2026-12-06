/**
 * @file route.ts
 * @project SlothVault
 * @module Project Capability API
 * @description Reports independent reading and download access decisions for a published project.
 * @logic Read current policy and session memberships on every request and return access decisions without shared caching.
 * @dependencies HTTP route helpers, content-access, viewer
 * @index_tags api,reading,download,membership
 * @author holic512
 */
import {defineRoute} from '@/server/http/handler'
import {resolvePublicProjectIds} from '@/server/services/public-content-ids'
import {apiOk} from '@/server/http/response'
import {resolveProjectAccess} from '@/server/services/content-access'
import {getRequestViewer} from '@/server/auth/viewer'

export const POST = defineRoute<{ id: string }>(async (request, context) => {
    const {projectId} = await resolvePublicProjectIds(await context.params)
    const access = await resolveProjectAccess(projectId, await getRequestViewer(request))
    const response = apiOk(access)
    response.headers.set('Cache-Control', 'private, no-store')
    return response
}, {cacheControl: 'private, no-store'})
