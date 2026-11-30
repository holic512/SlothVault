'use client'

/**
 * @file public-navbar.tsx
 * @project SlothVault
 * @module Public Navigation
 * @description Provides shared homepage, independent article, project, account, locale, and theme navigation for public pages.
 * @logic Supply public destinations and account actions to the shared navigation shell while keeping the mobile drawer local. Render enabled public-plugin destinations in both desktop and mobile navigation.
 * @dependencies next/link, next-intl, navigation-shell, account-nav, brand-logo, theme-controls, plugin UI registry
 * @index_tags navbar,public,navigation,liquid-glass,branding,responsive
 * @author holic512
 */
import {useState} from 'react'

import {Button, Drawer} from 'antd'
import {FolderKanban, Menu, Newspaper} from 'lucide-react'
import {useTranslations} from 'next-intl'
import Link from 'next/link'
import {PluginMenuLinks} from '@/components/plugins/plugin-ui'
import {usePathname} from 'next/navigation'

import {NavigationShell} from '@/components/shell/navigation-shell'
import {ThemeControls} from '@/components/theme/theme-controls'
import {AccountNav} from '@/components/auth/account-nav'
import {BrandLogo} from '@/components/shell/brand-logo'
import type {SystemBranding} from '@/types/branding'

export function PublicNavbar({branding}: { branding: SystemBranding }) {
    const t = useTranslations('Nav')
    const pathname = usePathname()
    const [mobileOpen, setMobileOpen] = useState(false)

    return (
        <>
            <NavigationShell
                kind="public"
                brand={
                    <Link href="/" className="brand-lockup" aria-label="SlothVault home">
                        <BrandLogo branding={branding}/>
                        <span>Sloth<span className="brand-accent">Vault</span></span>
                    </Link>
                }
                links={
                    <>
                        <Link className={pathname === '/' ? 'is-active' : ''} href="/">
                            {t('home')}
                        </Link>
                        <Link
                            className={pathname.startsWith('/articles') ? 'is-active' : ''}
                            href="/articles"
                        >
                            <Newspaper size={15}/>
                            {t('articles')}
                        </Link>
                        <Link
                            className={pathname.startsWith('/project') ? 'is-active' : ''}
                            href="/project/projectList"
                        >
                            <FolderKanban size={15}/>
                            {t('projects')}
                        </Link>
                        <PluginMenuLinks surface="public"/>
                    </>
                }
                actions={
                    <>
                        <AccountNav/>
                        <ThemeControls/>
                        <Button
                            className="navigation-menu public-nav-menu"
                            aria-label={t('openMenu')}
                            icon={<Menu size={17}/>}
                            onClick={() => setMobileOpen(true)}
                        />
                    </>
                }
            />
            <Drawer
                className="mobile-nav-drawer"
                title="SlothVault"
                placement="right"
                size={320}
                open={mobileOpen}
                onClose={() => setMobileOpen(false)}
            >
                <nav className="mobile-nav-links" aria-label={t('mobileNavigation')}>
                    <Link
                        className={pathname === '/' ? 'is-active' : ''}
                        href="/"
                        onClick={() => setMobileOpen(false)}
                    >
                        {t('home')}
                    </Link>
                    <Link
                        className={pathname.startsWith('/articles') ? 'is-active' : ''}
                        href="/articles"
                        onClick={() => setMobileOpen(false)}
                    >
                        <Newspaper size={17}/>
                        {t('articles')}
                    </Link>
                    <Link
                        className={pathname.startsWith('/project') ? 'is-active' : ''}
                        href="/project/projectList"
                        onClick={() => setMobileOpen(false)}
                    >
                        <FolderKanban size={17}/>
                        {t('projects')}
                    </Link>
                    <PluginMenuLinks surface="public" onNavigate={() => setMobileOpen(false)}/>
                </nav>
            </Drawer>
        </>
    )
}
