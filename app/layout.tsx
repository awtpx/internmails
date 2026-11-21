import type { Metadata, Viewport } from 'next';
import { DM_Sans, JetBrains_Mono, Space_Grotesk } from 'next/font/google';
import { ToastProvider } from '@/components/Toast';
import './globals.css';

const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' });
const spaceGrotesk = Space_Grotesk({ subsets: ['latin'], variable: '--font-space-grotesk', display: 'swap' });
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains-mono', display: 'swap' });

export const metadata: Metadata = {
  title: 'InternMail - Internship outreach console',
  description:
    'Find verified HR, careers and internship emails for any company, then launch a personalised Gmail draft in one click. Free, crowdsourced, no paywalls.',
  applicationName: 'InternMail',
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = {
  themeColor: '#F8F9FC',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${dmSans.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-canvas font-sans text-body antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
