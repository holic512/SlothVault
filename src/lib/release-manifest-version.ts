/**
 * @file release-manifest-version.ts
 * @project SlothVault
 * @module Release format discovery
 * @description Share supported publication schemas between administrative selection and release services.
 * @logic New publications use v4; sealed v3 releases remain available for verification.
 * @dependencies None
 * @index_tags publication,manifest,version
 * @author holic512
 */
export const RELEASE_MANIFEST_VERSION = 4
export type ReleaseManifestVersion = 3 | typeof RELEASE_MANIFEST_VERSION
export const SUPPORTED_MANIFEST_VERSIONS: ReleaseManifestVersion[] = [3, RELEASE_MANIFEST_VERSION]

export function isReleaseManifestVersion(value: unknown): value is ReleaseManifestVersion {
    return value === 3 || value === RELEASE_MANIFEST_VERSION
}
