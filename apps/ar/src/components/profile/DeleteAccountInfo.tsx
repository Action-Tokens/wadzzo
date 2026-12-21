import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { platformBranding } from "@wadzzo/platform/branding";

/** Where `/delete-account` (and so the Google Play listing) lands on the profile page. */
export const DELETE_INFO_ID = "delete-account";

const { name } = platformBranding;
const { supportEmail } = platformBranding.contact;
const mailto = `mailto:${supportEmail}?subject=${encodeURIComponent(`Delete my ${name} account`)}`;

/**
 * How to delete an account, and what is deleted and kept, for the signed-out
 * profile page. Google Play requires it on a public page: the listing's
 * "delete account URL" is this one.
 */
export function DeleteAccountInfo() {
  return (
    <section
      id={DELETE_INFO_ID}
      aria-labelledby="delete-info-title"
      className="ar-bevel rounded-ar text-ar-dim scroll-mt-[124px] space-y-4 p-4 text-[12.5px] leading-relaxed"
    >
      <div>
        <h2 id="delete-info-title" className="font-hud text-ar-text text-[16px] font-bold">
          Delete your {name} account
        </h2>
        <p className="mt-1">
          You can delete your {name} account and its data at any time, on this page or in the {name}{" "}
          app.
        </p>
      </div>

      <Block title="On this page">
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            Tap <B>{platformBranding.auth.signInLabel}</B> above and sign in to the account you want
            to delete.
          </li>
          <li>
            On your profile, tap <B>Delete account</B> at the bottom.
          </li>
          <li>
            Type <B>DELETE</B>, then tap <B>Delete forever</B>.
          </li>
        </ol>
      </Block>

      <Block title="In the app">
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            Open the {name} app and go to your <B>Profile</B>.
          </li>
          <li>
            Scroll down and tap <B>Delete account</B>.
          </li>
          <li>
            Type <B>DELETE</B>, then tap <B>Delete forever</B>.
          </li>
        </ol>
      </Block>

      <Block title="Can't sign in, or your account runs a brand?">
        <p>
          Email{" "}
          <a href={mailto} className="text-ar-green-hot underline">
            {supportEmail}
          </a>{" "}
          from the address on your account and ask us to delete it.
        </p>
      </Block>

      <DeletedAndKept />
    </section>
  );
}

/** The same facts under the signed-in profile's Delete account button, folded until asked for. */
export function DeleteAccountDetails() {
  return (
    <details className="text-ar-dim group text-[12.5px] leading-relaxed">
      <summary className="text-ar-faint hover:text-ar-text flex cursor-pointer list-none items-center justify-center gap-1 py-1 text-[12px] [&::-webkit-details-marker]:hidden">
        What&rsquo;s deleted and what we keep
        <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="ar-bevel rounded-ar mt-2 space-y-4 p-4">
        <DeletedAndKept />
        <Block title="Does your account run a brand?">
          <p>
            Email{" "}
            <a href={mailto} className="text-ar-green-hot underline">
              {supportEmail}
            </a>{" "}
            and we&rsquo;ll delete it for you, brand included.
          </p>
        </Block>
      </div>
    </details>
  );
}

/**
 * Describes `shared/delete-account` in packages/api and the `onDelete`s in
 * schema.prisma: change them together.
 */
function DeletedAndKept() {
  return (
    <>
      <Block title="Deleted right away">
        <ul className="list-disc space-y-1 pl-4">
          <li>Your name, photo, bio, email address and every sign-in linked to the account</li>
          <li>Your collection, coins, redeemed codes and trail progress</li>
          <li>Your follows, likes, comments, event replies, bounty entries and messages</li>
          <li>The murals you added and your mural scans</li>
        </ul>
      </Block>

      <Block title="Empty your wallet first">
        <p>
          If you signed up with email, Google, Facebook or Apple, we hold your wallet&rsquo;s key.
          Send any collectibles, tokens or XLM in it to another wallet before you delete, or email
          us for help. We won&rsquo;t delete an account while its wallet still holds them.
        </p>
      </Block>

      <Block title="What we keep, and for how long">
        <ul className="list-disc space-y-1 pl-4">
          <li>
            <B>Purchase and sale records:</B> the item, amount and date, no longer linked to your
            account. Kept with no end date.
          </li>
          <li>
            <B>Security log:</B> your wallet address with the date and way you signed up, without
            your name or email. Kept with no end date.
          </li>
          <li>
            <B>Photo files you uploaded:</B> no longer linked to your account. Kept until you email
            us to erase them.
          </li>
          <li>
            <B>Blockchain records:</B> anything already on the public Stellar network is permanent,
            and nobody can erase it.
          </li>
        </ul>
      </Block>
    </>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="font-hud text-ar-text mb-1.5 text-[12.5px] font-bold">{title}</h3>
      {children}
    </div>
  );
}

const B = ({ children }: { children: ReactNode }) => (
  <strong className="text-ar-text font-semibold">{children}</strong>
);
