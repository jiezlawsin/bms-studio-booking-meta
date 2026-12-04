/** Plain layout for the public pages Meta App Review links to (no sign-in, no app chrome). */
export function PublicPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10 text-sm leading-6 text-stone-800 dark:text-stone-200">
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">ANINAG STUDIO</p>
      <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
      <p className="mt-1 text-xs text-stone-500">Last updated {updated}</p>
      <div className="mt-6 space-y-4 [&_h2]:mt-6 [&_h2]:text-base [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">{children}</div>
    </main>
  );
}

export const contactEmail = () => process.env.PRIVACY_CONTACT_EMAIL || null;
