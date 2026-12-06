/**
 * @file release-manifest-version.ts
 * @project SlothVault
 * @module Release format discovery
 * @description Share supported publication schemas between administrative selection and release services.
 * @logic Publications use the canonical v4 document manifest schema exclusively.
 * @dependencies None
 * @index_tags publication,manifest,version
 * @author holic512
 */
export const RELEASE_MANIFEST_VERSION = 4 as const
export type ReleaseManifestVersion = typeof RELEASE_MANIFEST_VERSION
export const SUPPORTED_MANIFEST_VERSIONS: ReleaseManifestVersion[] = [RELEASE_MANIFEST_VERSION]

export function isReleaseManifestVersion(value: unknown): value is ReleaseManifestVersion {
    return value === RELEASE_MANIFEST_VERSION
}
