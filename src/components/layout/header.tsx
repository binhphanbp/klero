'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { Search } from 'lucide-react';
import { FOOTER_MENU_ITEMS, NAV_ITEMS } from '@/data/site';
import { Button } from '@/components/ui/button';
import { useDownloadModal } from '@/components/layout/download-modal';
import { useCommandPalette } from '@/components/layout/command-palette';
import { useMarketPortfolio } from '@/components/providers/market-portfolio-provider';
import { cn } from '@/lib/utils';

export function Header() {
  const pathname = usePathname();
  const { openDownloadModal } = useDownloadModal();
  const { openPalette } = useCommandPalette();
  const { currency, toggleCurrency } = useMarketPortfolio();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 12);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      <header
        className={cn(
          'fixed top-0 left-0 right-0 z-50 transition-all duration-300',
          mobileOpen
            ? 'bg-[#010725] border-b border-white/10'
            : scrolled
              ? 'bg-[#010725]/95 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.75)] backdrop-blur-xl border-b border-white/10'
              : 'bg-[#010725]/80 backdrop-blur-md border-b border-white/[0.04]'
        )}
      >
        <div
          className={cn(
            'ff-container flex items-center justify-between gap-3 transition-[height] duration-300',
            scrolled || mobileOpen ? 'h-[72px] md:h-[78px]' : 'h-[72px] md:h-[96px]'
          )}
        >
          {/* Left: Logo + Vertical Divider + Crisp Nav Links */}
          <div className="flex min-w-0 items-center gap-4 xl:gap-10">
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              className="relative z-10 flex shrink-0 items-center transition-opacity hover:opacity-90"
              aria-label="Klero Home"
            >
              <Image
                src="/img/logo-klero.svg"
                alt="Klero"
                width={118}
                height={32}
                priority
                className="h-[28px] w-auto sm:h-[30px] lg:h-[28px] xl:h-[32px]"
              />
            </Link>

            <nav
              aria-label="Primary navigation"
              className="relative hidden items-center lg:flex"
            >
              <span
                aria-hidden="true"
                className="mr-5 hidden h-10 w-px bg-surface-elevated xl:block"
              />
              <ul className="flex items-center gap-0.5 xl:gap-2">
                {NAV_ITEMS.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'group relative inline-flex items-center whitespace-nowrap px-2 py-2 text-[12px] font-medium uppercase tracking-[0.07em] transition-colors duration-300 xl:px-3 xl:text-[14px] xl:tracking-[0.1em]',
                          active
                            ? 'text-white'
                            : 'text-white/80 hover:text-white'
                        )}
                      >
                        {item.label}
                        <span
                          className={cn(
                            'absolute bottom-1 left-2 right-2 h-[1px] origin-center bg-white transition-transform duration-300 xl:left-3 xl:right-3',
                            active
                              ? 'scale-x-100'
                              : 'scale-x-0 group-hover:scale-x-100'
                          )}
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>

          {/* Right: Quiet Utilities + Iconic Single Primary CTA */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 xl:gap-3">
            <button
              type="button"
              onClick={openPalette}
              aria-label="Open quick search (Ctrl+K)"
              title="Quick Search (Ctrl+K)"
              className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:h-10 sm:w-10 cursor-pointer"
            >
              <Search className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" />
            </button>

            <button
              type="button"
              onClick={toggleCurrency}
              aria-label={`Switch display currency (currently ${currency})`}
              title="Toggle display currency (USD / VND)"
              className="inline-flex h-9 items-center rounded-full px-2.5 text-[11px] font-bold uppercase tracking-[0.08em] text-white/85 transition-colors hover:bg-white/10 hover:text-white sm:h-10 sm:px-3 sm:text-xs cursor-pointer"
            >
              {currency}
            </button>

            <Button
              size="sm"
              onClick={() => openDownloadModal('ios')}
              className="hidden h-[44px] px-4 text-[12px] tracking-[0.07em] lg:inline-flex xl:h-[52px] xl:px-6 xl:text-[14px] xl:tracking-[0.1em]"
            >
              Download App
            </Button>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={
                mobileOpen ? 'Close navigation menu' : 'Open navigation menu'
              }
              aria-expanded={mobileOpen}
              className="relative flex h-[42px] w-[42px] items-center justify-center rounded-full bg-brand text-white transition-colors duration-300 hover:bg-blue-500 active:scale-95 sm:h-[45px] sm:w-[45px] lg:hidden cursor-pointer"
            >
              <span className="sr-only">Toggle Menu</span>
              <div className="flex h-4 w-5 flex-col items-center justify-between">
                <span
                  className={cn(
                    'block h-[2px] w-5 rounded-full bg-white transition-all duration-300',
                    mobileOpen && 'translate-y-[7px] rotate-45'
                  )}
                />
                <span
                  className={cn(
                    'block h-[2px] w-5 rounded-full bg-white transition-all duration-300',
                    mobileOpen && 'scale-x-0 opacity-0'
                  )}
                />
                <span
                  className={cn(
                    'block h-[2px] w-5 rounded-full bg-white transition-all duration-300',
                    mobileOpen && '-translate-y-[7px] -rotate-45'
                  )}
                />
              </div>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile & Tablet Fullscreen Drawer */}
      <AnimatePresence>
        {mobileOpen ? (
          <motion.nav
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            aria-label="Mobile navigation"
            className="fixed inset-0 z-40 flex flex-col items-center overflow-y-auto bg-[#010725] px-6 pt-[96px] pb-10 lg:hidden"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 flex items-center justify-center opacity-45"
            >
              <Image
                src="/img/blur-menu-mobile.png"
                alt=""
                width={900}
                height={900}
                className="h-auto w-[140%] max-w-none object-contain"
              />
            </div>

            <motion.ul
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 my-auto flex w-full max-w-[320px] flex-col items-center gap-1"
            >
              {FOOTER_MENU_ITEMS.map((item) => {
                const active = isActive(item.href);
                return (
                  <li key={item.href} className="w-full text-center">
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        'relative inline-block py-3 text-[22px] font-bold uppercase tracking-[0.08em] transition-colors',
                        active ? 'text-white' : 'text-white/75 hover:text-white'
                      )}
                    >
                      {item.label}
                      {active ? (
                        <span className="absolute right-0 bottom-1.5 left-0 h-[1.5px] bg-white" />
                      ) : null}
                    </Link>
                  </li>
                );
              })}

              <li className="mt-4 w-full">
                <button
                  type="button"
                  onClick={toggleCurrency}
                  className="flex h-12 w-full items-center justify-center rounded-full border border-white/15 bg-surface text-xs font-bold uppercase tracking-widest text-white cursor-pointer"
                >
                  Display Currency: {currency}
                </button>
              </li>

              <li className="mt-3 w-full">
                <Button
                  className="w-full"
                  onClick={() => {
                    setMobileOpen(false);
                    openDownloadModal('ios');
                  }}
                >
                  Download App
                </Button>
              </li>
            </motion.ul>
          </motion.nav>
        ) : null}
      </AnimatePresence>
    </>
  );
}
