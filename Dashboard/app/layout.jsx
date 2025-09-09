import './globals.css';

export const metadata = {
  title: 'Service Dashboard',
  description: 'Multi-tool orchestrator dashboard'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
