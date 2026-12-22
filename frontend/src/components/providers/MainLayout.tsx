'use client';

import { usePathname } from 'next/navigation';
import { Navigation } from '@/components/ui/organisms/Navigation';
import { NiddoAIChat } from '@/components/ui/organisms/NiddoAIChat';
import { createClient } from '@/utils/supabase/client';
import { useEffect, useState } from 'react';

export default function MainLayout({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();
    const [session, setSession] = useState<any>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const supabase = createClient();
        supabase.auth.getSession().then(({ data: { session } }) => {
            setSession(session);
            setLoading(false);
        });

        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            setSession(session);
        });

        return () => subscription.unsubscribe();
    }, []);

    const isAuthPage = pathname === '/login' || pathname === '/register' || pathname.startsWith('/onboarding');
    const isRoot = pathname === '/';

    // Hide navigation if it's an auth page, OR if we're on the root path and still loading or don't have a session
    const hideNav = isAuthPage || (isRoot && (loading || !session));

    // Pantallas diseñadas con colores claros fijos: en modo oscuro se adaptan desde globals.css
    const isPublicSurface = hideNav || pathname === '/forgot-password' || pathname === '/reset-password' || pathname.startsWith('/invite');

    return (
        <div className={`antialiased min-h-screen transition-all duration-300 ${isPublicSurface ? 'public-surface' : ''} ${!hideNav ? 'mb-20 md:mb-0 md:pl-28' : ''}`}>
            {!hideNav && <Navigation />}
            {!hideNav && <NiddoAIChat />}
            <div className={`w-full ${!hideNav ? 'max-w-7xl mx-auto' : ''}`}>
                {children}
            </div>
        </div>
    );
}
