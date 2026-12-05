import { Link } from 'react-router-dom';
import { LEGAL } from '../../lib/legal';
import { LegalPage } from './LegalPage';

const mail = <a href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>;

export function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Privacy notice"
      title={<>Your information, <em>handled with care.</em></>}
      intro={
        <>
          This notice explains what personal data {LEGAL.product} collects, why, who sees it and the rights you have under
          Botswana's {LEGAL.act}. We have kept it as plain as we can.
        </>
      }
    >
      <h2>1. Who is responsible for your data</h2>
      <p>
        {LEGAL.product} is operated by <strong>{LEGAL.controller}</strong>, {LEGAL.country}, which is the data controller
        for the personal data described here. You can reach our Data Protection Officer at {mail}.
      </p>
      <p>
        Businesses listed on {LEGAL.product} use it to manage their own appointments. When you book with a business, that
        business also receives your booking details and is responsible for how it uses them in running its service.
      </p>

      <h2>2. What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your name, email address, whether you are a customer or a business owner, and your 6-digit PIN (we store only a scrambled, one-way version of it, never the PIN itself).</li>
        <li><strong>Profile and location:</strong> your city and street address or area, and a phone number if you add one. We do not use your device's GPS; you choose your city yourself.</li>
        <li><strong>Bookings:</strong> the service, date, time, price, any note you add, and whether you cancelled or rescheduled. For a house-call booking, the address and phone number where the service should happen.</li>
        <li><strong>Messages</strong> you exchange with a business through {LEGAL.product}, and your favourites and "notify me" requests.</li>
        <li><strong>Business details</strong> (owners only): business name, category, description, address, contact details, services, prices and opening hours. These are public on your listing.</li>
        <li><strong>Notifications and emails</strong> we send you, kept so you can see them in the app.</li>
        <li><strong>Security data:</strong> a random device identifier stored in your browser, your IP address (used briefly to stop password-guessing and abuse, not stored in your profile) and sign-in session records.</li>
      </ul>
      <p>We do not collect payment card details, we do not run advertising, and we do not sell personal data.</p>

      <h2>3. Why we use it, and on what basis</h2>
      <ul>
        <li><strong>To provide the service you asked for</strong> (creating your account, making, changing and reminding you of bookings, messaging): this is necessary to perform our agreement with you.</li>
        <li><strong>To verify your email and keep accounts secure</strong> (sign-in codes, rate limits, fraud prevention): our legitimate interest in protecting you and the service, and our duty to keep data secure.</li>
        <li><strong>To show businesses near you:</strong> based on the city you chose, to perform the service.</li>
        <li><strong>Optional notifications</strong> such as "a slot opened up": your consent, which you can switch off at any time in your settings.</li>
      </ul>

      <h2>4. Who can see your data</h2>
      <ul>
        <li><strong>The business you book with</strong> sees your name, contact details, booking details, notes and messages to them. For house calls, they see the service address and phone number.</li>
        <li><strong>Our service providers</strong>, who process data only on our instructions: Railway (application hosting and database), GitHub (hosting of the app's web pages), Cloudflare (relaying our emails) and Google (delivering email, and showing maps when you open a business location).</li>
        <li><strong>Authorities</strong>, only where the law requires it.</li>
      </ul>

      <h2>5. Data stored outside Botswana</h2>
      <p>
        Our hosting and email providers run their servers outside Botswana, so your data is transferred to and stored in
        other countries. We use reputable providers that are bound by data-processing terms and security
        commitments, and we transfer only what is needed to run {LEGAL.product}. You can ask us at {mail} for details of
        the safeguards that apply.
      </p>

      <h2>6. How long we keep it</h2>
      <ul>
        <li>Your account, bookings and messages: for as long as your account is open. You can delete your account yourself at any time under Settings → Delete your account (or ask us to); everything is removed straight away, except anything we must keep by law.</li>
        <li>Email verification codes: expire after 10 minutes. Sign-in sessions: 30 days, or until you sign out.</li>
        <li>Backups: daily copies of the database are kept for 14 days and then overwritten, so deleted data disappears from backups within that time.</li>
      </ul>

      <h2>7. How we protect it</h2>
      <p>
        Connections are encrypted (HTTPS), PINs and session tokens are stored only in scrambled form, sign-in attempts are
        rate-limited, and access to the production systems is restricted. If a breach puts your rights at high risk,
        we will notify the {LEGAL.regulator} and tell you without undue delay, as the Act requires.
      </p>

      <h2>8. Your rights</h2>
      <p>Under the {LEGAL.act} you can ask us to:</p>
      <ul>
        <li>give you a copy of the personal data we hold about you;</li>
        <li>correct data that is wrong (you can also edit most of it yourself in your settings);</li>
        <li>delete your data (you can do this yourself in Settings), or restrict how we use it;</li>
        <li>give you your data in a portable format;</li>
        <li>stop processing you object to, and withdraw any consent you gave.</li>
      </ul>
      <p>
        Email {mail} from the address on your account. We will reply within one month. If you are unhappy with our
        answer, you have the right to complain to the {LEGAL.regulator}.
      </p>

      <h2>9. Children</h2>
      <p>
        {LEGAL.product} accounts are for people aged {LEGAL.minimumAge} and over. A parent or guardian can book on behalf of
        a younger person from their own account. If you believe a child under {LEGAL.minimumAge} has created an account,
        contact us and we will remove it.
      </p>

      <h2>10. Data stored on your device</h2>
      <p>
        We keep a few small items in your browser's storage: your sign-in token, the random device identifier, and whether
        you have already seen the introduction or the install prompt. These are needed for the app to work; we use no
        advertising or tracking cookies.
      </p>

      <h2>11. Changes</h2>
      <p>
        If we change this notice in a way that matters, we will tell you in the app or by email before the change takes
        effect. See also our <Link to="/terms">Terms of use</Link>.
      </p>
    </LegalPage>
  );
}
