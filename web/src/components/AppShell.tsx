import { useState } from 'react';
import { toast } from 'sonner';
import { NavLink, Outlet, Link, useLocation } from 'react-router';
import { BookOpen, CalendarDays, House, LayoutGrid, PanelLeftClose, PanelLeftOpen, Plus, SlidersHorizontal, Trash2, UserRound } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, formError } from '../lib/api';
import { useMe } from '../lib/session';
import { useRecipeFilters } from '../lib/recipes';
import { Logo, formatDate } from './ui';
import { SidebarFilters } from './Filters';
import { SidebarCollections } from './SidebarCollections';
import { ThemeSwitch } from './ThemeSwitch';
import { queryKeys } from '../lib/queryKeys';

const navItem = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 no-underline ${isActive ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-2 hover:bg-line/60'}`;

const iconItem = ({ isActive }: { isActive: boolean }) =>
  `flex size-11 items-center justify-center rounded-[10px] no-underline ${isActive ? 'bg-accent-soft text-accent-ink' : 'text-ink-2 hover:bg-line/60'}`;

const COLLAPSED_KEY = 'wc-sidebar-collapsed';

/** Collapsed or not, remembered by this browser. */
function useCollapsed() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const set = (next: boolean) => {
    setCollapsed(next);
    try {
      if (next) localStorage.setItem(COLLAPSED_KEY, '1');
      else localStorage.removeItem(COLLAPSED_KEY);
    } catch {
      // Private mode: it still works until the page is reloaded.
    }
  };
  return [collapsed, set] as const;
}

/** Desktop: just the icons, so pages like the meal plan get the full width. */
function SidebarRail({ onExpand }: { onExpand: () => void }) {
  const { me } = useMe();
  const onRecipes = useLocation().pathname === '/';
  const { tags } = useRecipeFilters();
  return (
    <aside aria-label="Sidebar" className="hidden w-[68px] shrink-0 flex-col items-center gap-5 overflow-y-auto border-r border-line bg-sidebar py-6 md:sticky md:top-0 md:flex md:h-screen">
      {/* The logo is the expand button: on hover or keyboard focus it fades into the expand icon, in the same spot so nothing below moves. */}
      <button
        type="button"
        onClick={onExpand}
        aria-label="Expand sidebar"
        title="Expand sidebar"
        className="group relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px]"
      >
        <span aria-hidden="true" className="motion-safe:transition-opacity motion-safe:duration-150 group-hover:opacity-0 group-focus-visible:opacity-0">
          <Logo />
        </span>
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center rounded-[10px] bg-line/60 text-ink opacity-0 motion-safe:transition-opacity motion-safe:duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <PanelLeftOpen size={18} />
        </span>
      </button>
      <nav aria-label="Main" className="flex flex-col items-center gap-1">
        <NavLink to="/" end aria-label="Recipes" title="Recipes" className={iconItem}>
          <BookOpen size={19} aria-hidden="true" />
        </NavLink>
        {me && (
          <>
            <NavLink to="/plan" aria-label="Meal plan" title="Meal plan" className={iconItem}>
              <CalendarDays size={19} aria-hidden="true" />
            </NavLink>
            <NavLink to="/settings" aria-label="Household settings" title="Household settings" className={iconItem}>
              <House size={19} aria-hidden="true" />
            </NavLink>
          </>
        )}
        <NavLink to="/collections" aria-label="Collections" title="Collections" className={iconItem}>
          <LayoutGrid size={19} aria-hidden="true" />
        </NavLink>
      </nav>
      {onRecipes && (
        // Filters live in the full sidebar; this opens it.
        <button
          type="button"
          onClick={onExpand}
          aria-label={tags.length ? `Filters, ${tags.length} on` : 'Filters'}
          title="Filters"
          className="relative flex size-11 cursor-pointer items-center justify-center rounded-[10px] text-ink-2 hover:bg-line/60"
        >
          <SlidersHorizontal size={18} aria-hidden="true" />
          {tags.length > 0 && (
            <span className="absolute top-1 right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-label font-bold text-on-accent">{tags.length}</span>
          )}
        </button>
      )}
      <div className="mt-auto flex flex-col items-center gap-2 border-t border-line pt-4">
        {me ? (
          <>
            <NavLink to="/trash" aria-label="Trash" title="Trash" className={iconItem}>
              <Trash2 size={17} aria-hidden="true" />
            </NavLink>
            <NavLink to="/me" aria-label={`${me.username} · Me`} title={`${me.username} · Me, settings and API keys`} className="rounded-full no-underline">
              <Avatar name={me.username} />
            </NavLink>
          </>
        ) : (
          <NavLink to="/login" aria-label="Sign in" title="Sign in" className={iconItem}>
            <UserRound size={19} aria-hidden="true" />
          </NavLink>
        )}
      </div>
    </aside>
  );
}

function Sidebar() {
  const { me } = useMe();
  const [collapsed, setCollapsed] = useCollapsed();
  const onRecipes = useLocation().pathname === '/';
  if (collapsed) return <SidebarRail onExpand={() => setCollapsed(false)} />;
  return (
    <aside aria-label="Sidebar" className="hidden w-[260px] shrink-0 flex-col gap-7 overflow-y-auto border-r border-line bg-sidebar px-5 py-6 md:sticky md:top-0 md:flex md:h-screen">
      <div className="flex items-center justify-between gap-2">
        <Link to="/" className="flex items-center gap-2.5 text-ink no-underline">
          <Logo />
          <span className="text-subheading font-bold tracking-tight">We Cooked</span>
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="-mr-2 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[9px] text-muted hover:bg-line/60 hover:text-ink"
        >
          <PanelLeftClose size={18} aria-hidden="true" />
        </button>
      </div>
      <nav aria-label="Main" className="flex flex-col gap-0.5">
        <NavLink to="/" end className={navItem}>
          <BookOpen size={18} aria-hidden="true" /> Recipes
        </NavLink>
        {me && (
          <>
            <NavLink to="/plan" className={navItem}>
              <CalendarDays size={18} aria-hidden="true" /> Meal plan
            </NavLink>
            <NavLink to="/settings" className={navItem}>
              <House size={18} aria-hidden="true" /> Household settings
            </NavLink>
          </>
        )}
      </nav>

      <SidebarCollections />
      {onRecipes && <SidebarFilters />}

      <div className="mt-auto flex flex-col gap-2 border-t border-line pt-4">
        <ThemeSwitch className="mb-1" />
        {me && (
          <NavLink to="/trash" className={({ isActive }) => `flex items-center gap-2 px-1 text-secondary no-underline ${isActive ? 'font-semibold text-accent-ink' : 'text-muted hover:text-ink'}`}>
            <Trash2 size={14} aria-hidden="true" /> Trash
          </NavLink>
        )}
        {me ? (
          <NavLink to="/me" className="flex items-center gap-2.5 rounded-[10px] px-1 py-1.5 text-ink no-underline hover:bg-line/60">
            <Avatar name={me.username} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-semibold">{me.username}</span>
              <span className="text-secondary text-muted">Me · settings and API keys</span>
            </span>
          </NavLink>
        ) : (
          <Link to="/login" className="flex h-11 items-center justify-center rounded-[10px] bg-ink font-semibold text-page no-underline">
            Sign in
          </Link>
        )}
      </div>
    </aside>
  );
}

function BottomTabs() {
  const { me } = useMe();
  const tab = ({ isActive }: { isActive: boolean }) => `flex w-16 flex-col items-center gap-0.5 text-label no-underline ${isActive ? 'font-semibold text-accent-ink' : 'text-muted'}`;
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 flex h-[72px] items-center justify-around border-t border-line bg-surface px-2 pb-[max(8px,env(safe-area-inset-bottom))] md:hidden">
      <NavLink to="/" end className={tab}>
        <BookOpen size={22} aria-hidden="true" /> Recipes
      </NavLink>
      {me ? (
        <>
          <NavLink to="/plan" className={tab}>
            <CalendarDays size={22} aria-hidden="true" /> Plan
          </NavLink>
          <Link
            to="/recipes/new"
            aria-label="New recipe"
            className="-mt-[18px] flex size-[52px] items-center justify-center rounded-full bg-accent text-on-accent shadow-[0_6px_16px_rgba(47,107,79,0.35)]"
          >
            <Plus size={22} aria-hidden="true" />
          </Link>
          <NavLink to="/collections" className={tab}>
            <LayoutGrid size={22} aria-hidden="true" /> Collections
          </NavLink>
          <NavLink to="/me" className={tab}>
            <UserRound size={22} aria-hidden="true" /> Me
          </NavLink>
        </>
      ) : (
        <NavLink to="/login" className={tab}>
          <UserRound size={22} aria-hidden="true" /> Sign in
        </NavLink>
      )}
    </nav>
  );
}

export function Avatar({ name }: { name: string }) {
  const initials = [...name.trim()].slice(0, 2).join('').toUpperCase();
  return <span className="flex size-[34px] shrink-0 items-center justify-center rounded-full bg-accent-soft text-secondary font-bold text-accent-ink">{initials}</span>;
}

/** Shown on every page after /admin reset this member's password. */
function ResetNotice() {
  const { me } = useMe();
  const qc = useQueryClient();
  const dismiss = useMutation({
    mutationFn: () => api.post('/me/notice/dismiss'),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.me }),
    onError: (err) => toast.error(formError(err) ?? 'Could not hide the notice'),
  });
  if (!me?.passwordResetAt) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warn-soft px-4 py-3 text-warn-ink">
      <span>
        Your password was reset on {formatDate(me.passwordResetAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} using a link from the admin page. If that was not you, tell
        your household.
      </span>
      <button type="button" onClick={() => dismiss.mutate()} className="cursor-pointer font-semibold underline">
        Got it
      </button>
    </div>
  );
}

export function AppShell() {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="flex flex-1 flex-col gap-5 px-4 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
          <ResetNotice />
          <Outlet />
        </main>
      </div>
      <BottomTabs />
    </div>
  );
}
