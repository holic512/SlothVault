'use client'

/**
 * @file theme-controls.tsx
 * @project SlothVault
 * @module Theme and Locale Controls
 * @description Exposes visual style, shared card and popup appearance, light/dark mode, and language controls for every application surface.
 * @logic Persist appearance preferences independently, pass pointer or keyboard origins to theme reveals, and restore appearance selections when supported persistence fails.
 * @dependencies antd, next-intl, app-theme-context, app-style-context, public-nav-style-context, preferences API
 * @index_tags theme,style,public-nav,liquid-glass,locale,standard,accessibility
 * @author holic512
 */

import {useRef, useTransition} from 'react'

import {App, Button, Popover, Segmented, Typography} from 'antd'
import {Moon, PanelsTopLeft, Sun} from 'lucide-react'
import {useLocale, useTranslations} from 'next-intl'
import {useRouter} from 'next/navigation'

import {useAppTheme, useResolvedAppTheme} from '@/components/providers/app-theme-context'
import {useAppStyle} from '@/components/providers/app-style-context'
import {SurfaceAppearanceControl} from '@/components/theme/surface-appearance-control'
import {PopupSurface} from '@/components/ui/popup-surface'
import {apiFetch} from '@/lib/api-client'
import {isAppTheme} from '@/theme/app-theme'
import type {ThemeTransitionOrigin} from '@/theme/theme-transition'
import {isAppStyle} from '@/theme/app-style'

export function ThemeControls() {
    const t = useTranslations('ThemeToggle')
    const locale = useLocale()
    const router = useRouter()
    const {setTheme} = useAppTheme()
    const {message} = App.useApp()
    const resolvedTheme = useResolvedAppTheme()
    const {style, setStyle} = useAppStyle()
    const [changingLocale, startLocaleTransition] = useTransition()
    const [changingTheme, startThemeTransition] = useTransition()
    const [changingStyle, startStyleTransition] = useTransition()
    const light = resolvedTheme === 'light'
    const modeSection = useRef<HTMLDivElement>(null)
    const pointerOrigin = useRef<ThemeTransitionOrigin | undefined>(undefined)

    const changeTheme = (nextTheme: string | number) => {
        const theme = String(nextTheme)
        if (!isAppTheme(theme) || theme === resolvedTheme) return

        const option = modeSection.current?.querySelector<HTMLElement>(`[data-theme-option="${theme}"]`)
        const bounds = option?.getBoundingClientRect()
        const origin = pointerOrigin.current ?? (bounds ? {
            x: bounds.left + bounds.width / 2,
            y: bounds.top + bounds.height / 2,
        } : undefined)
        pointerOrigin.current = undefined
        setTheme(theme, origin)
        startThemeTransition(async () => {
            await apiFetch('/api/preferences/theme', {
                method: 'POST',
                body: JSON.stringify({theme}),
            })
            router.refresh()
        })
    }

    const changeStyle = (nextStyle: string | number) => {
        const next = String(nextStyle)
        if (!isAppStyle(next) || next === style) return

        const previousStyle = style
        setStyle(next)
        startStyleTransition(async () => {
            try {
                await apiFetch('/api/preferences/style', {
                    method: 'POST',
                    body: JSON.stringify({style: next}),
                })
                router.refresh()
            } catch (error) {
                setStyle(previousStyle)
                message.error(error instanceof Error ? error.message : t('messages.styleSaveFailed'))
            }
        })
    }

    const changeLocale = (nextLocale: string | number) => {
        startLocaleTransition(async () => {
            await apiFetch('/api/preferences/locale', {
                method: 'POST',
                body: JSON.stringify({locale: String(nextLocale)}),
            })
            router.refresh()
        })
    }

    const content = (
        <PopupSurface className="theme-panel" padding={12}>
            <div className="theme-control-section">
                <Typography.Text type="secondary">{t('section.style')}</Typography.Text>
                <Segmented
                    block
                    aria-label={t('section.style')}
                    disabled={changingStyle}
                    value={style}
                    onChange={changeStyle}
                    options={[
                        {
                            label: <span className="theme-style-option"><PanelsTopLeft size={14}
                                                                                       aria-hidden/>{t('style.mono')}</span>,
                            value: 'mono',
                        },
                        {
                            label: <span className="theme-style-option"><span className="theme-standard-dot"
                                                                              aria-hidden="true"/>{t('style.standard')}</span>,
                            value: 'saas',
                        },
                    ]}
                />
            </div>
            <div className="theme-control-section">
                <Typography.Text type="secondary">{t('section.cardStyle')}</Typography.Text>
                <SurfaceAppearanceControl/>
            </div>
            <div
                className="theme-control-section"
                ref={modeSection}
                onPointerDownCapture={(event) => {
                    pointerOrigin.current = {x: event.clientX, y: event.clientY}
                }}
                onPointerCancelCapture={() => {
                    pointerOrigin.current = undefined
                }}
                onKeyDownCapture={() => {
                    pointerOrigin.current = undefined
                }}
            >
                <Typography.Text type="secondary">{t('section.mode')}</Typography.Text>
                <Segmented
                    block
                    aria-label={t('section.mode')}
                    disabled={changingTheme}
                    value={light ? 'light' : 'dark'}
                    onChange={changeTheme}
                    options={[
                        {
                            label: <span className="theme-style-option" data-theme-option="light"><Sun size={14}
                                                                                                       aria-hidden/>{t('mode.light')}</span>,
                            value: 'light'
                        },
                        {
                            label: <span className="theme-style-option" data-theme-option="dark"><Moon size={14}
                                                                                                       aria-hidden/>{t('mode.dark')}</span>,
                            value: 'dark'
                        },
                    ]}
                />
            </div>
            <div className="theme-control-section">
                <Typography.Text type="secondary">{t('section.language')}</Typography.Text>
                <Segmented
                    block
                    aria-label={t('section.language')}
                    disabled={changingLocale}
                    value={locale}
                    onChange={changeLocale}
                    options={[
                        {label: t('language.en'), value: 'en'},
                        {label: t('language.zh'), value: 'zh'},
                    ]}
                />
            </div>
        </PopupSurface>
    )

    return (
        <Popover content={content} trigger="click" placement="bottom" arrow={false}
                 classNames={{root: 'theme-controls-popup'}}>
            <Button
                className="icon-action"
                aria-label={t('aria.openThemeSettings')}
                icon={light ? <Sun size={17}/> : <Moon size={17}/>}
            />
        </Popover>
    )
}
