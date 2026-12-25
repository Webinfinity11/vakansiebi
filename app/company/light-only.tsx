'use client';
import { useLayoutEffect } from 'react';
import { applyTheme, readTheme } from '@/lib/theme';

/* The company workspace has one, light design. Someone who chose dark on the public site got a
   mix of the two here: dark menus and faded text on white. Their choice returns on leaving. */
export function LightOnly() {
  useLayoutEffect(() => {
    applyTheme('light');
    return () => {
      applyTheme(readTheme(localStorage));
    };
  }, []);
  return null;
}
