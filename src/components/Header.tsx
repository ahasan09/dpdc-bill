import { Cloud, LogOut, Monitor, Moon, Sun, Trash2, User } from 'lucide-react'
import type { AuthState } from '../hooks/useAuth'
import type { ThemeChoice } from '../hooks/useTheme'
import { AppLogo } from './AppLogo'
import { useI18n } from '../lib/i18n'
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Skeleton } from './ui/skeleton'

export function Header({
  auth,
  theme,
  onCycleTheme,
  onSignIn,
  onSignOut,
  onDeleteData,
}: {
  auth: AuthState
  theme: ThemeChoice
  onCycleTheme: () => void
  onSignIn: () => void
  onSignOut: () => void
  onDeleteData: () => void
}) {
  const { t, lang, setLang } = useI18n()

  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor
  const themeLabel = theme === 'light' ? t('themeLight') : theme === 'dark' ? t('themeDark') : t('themeSystem')
  const user = auth.status === 'signedIn' ? auth.user : null
  const initials = (user?.displayName || user?.email || '?').trim().charAt(0).toUpperCase()

  return (
    <header className="glass z-40 border-b bg-(--glass) shadow-none sm:sticky sm:top-0">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
        <a href="#check" className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <AppLogo className="size-8 rounded-lg shadow-sm" />
          <span className="flex flex-col leading-none">
            <span className="text-[15px] font-semibold">{t('appName')}</span>
            <span className="mt-0.5 text-[11px] text-muted-foreground">{t('appSubtitle')}</span>
          </span>
        </a>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            lang={lang === 'en' ? 'bn' : 'en'}
            // Starts with the visible word, so voice control can find the button by what it shows.
            aria-label={`${t('language')} (${t('languageLabel')})`}
            onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
          >
            {t('language')}
          </Button>
          <Button variant="ghost" size="icon" onClick={onCycleTheme} aria-label={themeLabel} title={themeLabel}>
            <ThemeIcon />
          </Button>

          {auth.status === 'signedOut' && (
            <Button size="sm" className="ml-1" onClick={onSignIn}>
              <User /> {t('signIn')}
            </Button>
          )}
          {auth.status === 'loading' && <Skeleton className="ml-1 size-8 rounded-full" aria-hidden="true" />}
          {user && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t('accountMenu')}
                  className="ml-1 rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <Avatar>
                    {user.photoURL && <AvatarImage src={user.photoURL} alt="" referrerPolicy="no-referrer" />}
                    <AvatarFallback>{initials}</AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="flex items-center gap-2 font-normal text-muted-foreground">
                  <Cloud className="size-4 shrink-0" />
                  <span className="truncate">{t('syncedAs', { name: user.displayName || user.email || '' })}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onSignOut}>
                  <LogOut /> {t('signOut')}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={onDeleteData}>
                  <Trash2 /> {t('deleteCloudData')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </header>
  )
}
