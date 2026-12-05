import { Link } from 'react-router-dom';
import { LEGAL } from '../../lib/legal';
import { LegalPage } from './LegalPage';

const mail = <a href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>;

export function TermsPage() {
  return (
    <LegalPage
      eyebrow="Terms of use"
      title={<>The ground rules, <em>in plain language.</em></>}
      intro={
        <>
          These terms apply when you use {LEGAL.product} to find and book appointments, or to take bookings as a business.
          By creating an account you agree to them.
        </>
      }
    >
      <h2>1. About {LEGAL.product}</h2>
      <p>
        {LEGAL.product} is a booking platform operated by <strong>{LEGAL.controller}</strong>, {LEGAL.country}. We connect
        customers with independent businesses. <strong>We are not the provider of the services you book.</strong> The
        appointment itself (the haircut, the massage, the class) is an agreement between you and the business.
      </p>

      <h2>2. Your account</h2>
      <ul>
        <li>You must be at least {LEGAL.minimumAge} years old to create an account.</li>
        <li>Give accurate details, keep your PIN private, and tell us at {mail} if you think someone else has used your account.</li>
        <li>You are responsible for what happens under your account.</li>
      </ul>

      <h2>3. Booking as a customer</h2>
      <ul>
        <li>A booking is a request until the business confirms it, unless the business accepts bookings automatically.</li>
        <li>Prices are shown in Botswana Pula (BWP) and are set by the business. {LEGAL.product} does not take payment; you pay the business directly as you agree with them.</li>
        <li>You can cancel or reschedule in the app up to {LEGAL.cancellationHours} hours before the start time. After that, contact the business directly; any late-cancellation or no-show charge is between you and them.</li>
        <li>For house calls, give an accurate address and make sure someone is available at the booked time.</li>
      </ul>

      <h2>4. Taking bookings as a business</h2>
      <ul>
        <li>Your listing (name, services, prices, hours, photos and descriptions) must be accurate and lawful, and you must hold any licences your trade requires.</li>
        <li>Keep your availability up to date and honour the bookings you confirm. If you must cancel, do it in the app so the customer is told straight away.</li>
        <li>You receive customers' personal data only to deliver the booked service. Do not use it for unrelated marketing or share it with others, and handle it in line with the {LEGAL.act}.</li>
        <li>We may review, hide or remove listings that are inaccurate, misleading, or break these terms.</li>
      </ul>

      <h2>5. Acceptable use</h2>
      <p>Do not use {LEGAL.product} to:</p>
      <ul>
        <li>make fake bookings, impersonate someone, or send abusive, threatening or unsolicited messages;</li>
        <li>offer illegal services, or post content that infringes someone else's rights;</li>
        <li>try to break, overload, scrape or gain unauthorised access to the service or other people's accounts.</li>
      </ul>
      <p>We may suspend or close accounts that break these rules, and we will usually tell you why.</p>

      <h2>6. Availability of the service</h2>
      <p>
        We work hard to keep {LEGAL.product} running and reminders on time, but we cannot promise it will always be
        available or error-free. Emails and notifications can be delayed or filtered by your provider, so please check
        your bookings in the app.
      </p>

      <h2>7. Responsibility</h2>
      <p>
        Businesses are responsible for the services they provide. To the extent the law allows, {LEGAL.controller} is not
        liable for the quality, safety or outcome of a booked service, or for indirect losses arising from use of the
        platform. Nothing in these terms takes away rights you have as a consumer under the laws of Botswana.
      </p>

      <h2>8. Your data</h2>
      <p>
        How we handle personal data is explained in our <Link to="/privacy">Privacy notice</Link>.
      </p>

      <h2>9. Closing your account</h2>
      <p>
        You can stop using {LEGAL.product} at any time. To close your account and delete your data, use Settings → Delete
        your account, or email {mail} from the address on your account. Any upcoming appointments are cancelled and the
        other side is told.
      </p>

      <h2>10. Changes and governing law</h2>
      <p>
        We may update these terms as {LEGAL.product} grows; if a change matters, we will tell you before it takes effect.
        These terms are governed by the laws of {LEGAL.country}, and the courts of {LEGAL.country} have jurisdiction.
      </p>
    </LegalPage>
  );
}
