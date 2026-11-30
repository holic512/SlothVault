import type {DocumentV1} from '@/modules/document/core'
import type {ProjectAccess} from '@/lib/content-access'
import {ProjectAccessNotice} from './project-access-notice'
import {DocumentView} from '@/modules/document/reader/document-view'

type HomeData = { projectId: string; content: DocumentV1; updatedAt: string }

export function ProjectHomeView({home, access}: { home: HomeData; access: ProjectAccess }) {
    return (
        <main className="project-home-main">
            <div className="project-home-container" data-telemetry-reader={access.canRead ? 'true' : undefined}>
                <ProjectAccessNotice access={access} capability={access.canRead ? 'download' : 'read'}/>
                <DocumentView content={home.content} projectId={home.projectId} canDownload={access.canDownload}
                              className="project-home-markdown" presentation="landing"/>
            </div>
        </main>
    )
}
