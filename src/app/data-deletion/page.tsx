import { PublicPage, contactEmail } from "@/components/PublicPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Data deletion · ANINAG STUDIO" };

export default function DataDeletionPage({ searchParams }: { searchParams: { code?: string } }) {
  const email = contactEmail();
  const code = searchParams.code && /^[a-f0-9]{8,64}$/i.test(searchParams.code) ? searchParams.code : null;
  return (
    <PublicPage title="Deleting your data" updated="3 December 2026">
      {code && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
          Deletion request <span className="font-mono">{code}</span> has been processed. Any conversation data we held for your account
          was deleted when the request arrived.
        </div>
      )}
      <p>You can ask ANINAG STUDIO to delete the messages and profile information we keep from Facebook Messenger and Instagram.</p>

      <h2>How to ask</h2>
      <ul>
        <li>
          <strong>Message us</strong> on our Facebook Page or Instagram account and say you want your data deleted. Our staff
          will delete your conversation, attachments and profile information and confirm in the chat.
        </li>
        {email && (
          <li>
            <strong>Email</strong> <a className="underline" href={`mailto:${email}`}>{email}</a> with your Facebook or Instagram name.
          </li>
        )}
        <li>
          <strong>Through Facebook:</strong> go to Settings &amp; privacy → Settings → Apps and websites, find our app and choose
          Remove, then request deletion. We delete matching data automatically and give you a confirmation code.
        </li>
      </ul>

      <h2>What gets deleted</h2>
      <p>
        Your messages and our replies, photos and files, your name, profile picture and Meta ID, and any email or phone number
        linked in the chat. Records that hold no message content or contact details, such as counts used in our reports, may be kept.
        Bookings and payments you made with us are handled under our booking terms.
      </p>
    </PublicPage>
  );
}
