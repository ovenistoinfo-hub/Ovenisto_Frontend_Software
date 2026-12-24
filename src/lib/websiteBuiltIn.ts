// What the public website shows by itself while staff leave a box empty. Copied from the website's own
// pages (Index.tsx, ContactPage.tsx, each PageHero); keep them in step when those change.
const unsplash = (id: string, w: number) => `https://images.unsplash.com/${id}?w=${w}&q=70`;

export const BUILT_IN_HERO_PHOTOS = ["photo-1565299624946-b28f40a0ae38", "photo-1513104890138-7c749659a591", "photo-1574071318508-1cdbab80d002"].map((id) => unsplash(id, 1280));

export const BUILT_IN_EVENT_PHOTOS = ["photo-1555244162-803834f70033", "photo-1530103862676-de8c9debad1d", "photo-1519225421980-715cb0215aed"].map((id) => unsplash(id, 600));

export const BUILT_IN_BANNER_PHOTOS: Record<string, string> = {
  menu: unsplash("photo-1513104890138-7c749659a591", 600),
  reservation: unsplash("photo-1517248135467-4c7edcad34c4", 600),
  about: unsplash("photo-1555396273-367ea4eb4db5", 600),
  contact: unsplash("photo-1555396273-367ea4eb4db5", 600),
  events: unsplash("photo-1530103862676-de8c9debad1d", 600),
  kitchen: unsplash("photo-1555396273-367ea4eb4db5", 600),
};

export const BUILT_IN_FAQS = [
  { q: "What are your delivery hours?", a: "We deliver during each branch's opening hours, shown on its card above." },
  { q: "Do you offer catering services?", a: "Yes! Send a request from the Events & Catering page, or call your nearest branch — the numbers are listed above." },
  { q: "What areas do you deliver to?", a: "We deliver across Lahore including LDA Avenue, DHA, Johar Town, Model Town, and surrounding areas." },
  { q: "How can I track my order?", a: "After you place an order you get a tracking page that updates live. My Orders keeps your recent orders on this device." },
  { q: "Do you accept online payments?", a: "Where the branch offers it, you can pay by card at checkout. Otherwise pay cash to the rider on delivery, or at the counter when you pick up." },
];

// Plain-text copy of the website's built-in Privacy and Terms (pages/LegalPages.tsx): a blank line is a
// paragraph, a block of "- " lines is a list, the same rule the website uses for staff text.
const list = (...items: string[]) => items.map((i) => `- ${i}`).join("\n");

export const BUILT_IN_LEGAL = {
  privacy: {
    updated: "14 October 2026",
    intro: "What this website collects when you order, book or sign in, and what it is used for.",
    sections: [
      {
        title: "What we collect",
        body: list(
          "When you order or book: your name, mobile number, delivery address and landmark, special instructions and the food you choose.",
          'When you tap "Use my current location": your GPS point, saved with that delivery order or booking so the rider can find you.',
          "Your account: sign-in is handled by Google Firebase (Google, email and password, or a code sent by SMS). We keep your account id with your orders and bookings, so My Orders shows them on any device.",
          "Event requests and dish suggestions: what you type in those forms.",
          "Online payments: you enter your card on Safepay's page, not ours. We receive whether the payment went through and the amount, never your card number.",
        ),
      },
      {
        title: "How we use it",
        body: `${list(
          "To prepare, deliver and track your order or booking, and to call you about it.",
          "To apply offers. For the first-order discount we check your account and phone number against earlier website orders.",
          "To answer your event or catering request.",
        )}\n\nBranch staff and the rider delivering your order see the details they need for it.`,
      },
      {
        title: "Services we use",
        body: list(
          "Google Firebase, for sign-in.",
          "Safepay, for card payments.",
          "OpenStreetMap Nominatim: when you use your current location, your point is sent there to look up the street name.",
          "Google Maps, to show a map of your point and directions to a branch.",
        ),
      },
      {
        title: "Stored in your browser",
        body: 'Your cart, chosen branch, light or dark theme, recent orders and bookings on this device, and the "Coming soon" dishes you voted for. To suggest your nearest branch, the site asks for your location once and uses it only in your browser. We don\'t use advertising or analytics trackers.',
      },
      {
        title: "Your choices",
        body: "You can order without sharing your location by typing the address. To correct or delete your details, contact your branch.",
      },
    ],
  },
  terms: {
    updated: "14 October 2026",
    intro: "How ordering, payment, offers and bookings work on this website.",
    sections: [
      {
        title: "Orders",
        body: list(
          "Prices, tax and the delivery fee are worked out by the branch when you check out, and shown before you place the order.",
          "An order is a request until the branch accepts it. The branch can decline it; the order page then shows the reason.",
          "Delivery and preparation times are estimates. A branch can set a minimum order for delivery.",
          "Dishes can sell out. Some are served only at certain times, and a booking that includes certain dishes must be made hours ahead.",
        ),
      },
      {
        title: "Payment",
        body: list(
          "Pay cash to the rider, or at the counter when you pick up.",
          "Where the branch offers it, you can pay by card through Safepay. An online order reaches the branch only after the payment goes through, and is cancelled if it isn't paid within 30 minutes.",
          "If the branch declines an order you paid for, the branch refunds it.",
        ),
      },
      {
        title: "Offers",
        body: list(
          "One offer per order: a deal, a promo code and the first-order discount don't combine.",
          "The first-order discount is for a signed-in customer's first website order, checked by account and phone number, while the branch has it switched on. The branch can change or end it.",
        ),
      },
      {
        title: "Bookings and events",
        body: list(
          "A booking is a request until the branch confirms it. Pre-ordered food is paid at the visit, pickup or delivery.",
          "An event or catering form is a request for a quote. Nothing is booked or charged until you agree it with the branch.",
        ),
      },
      {
        title: "Your account",
        body: "Keep your sign-in to yourself. A branch can refuse orders or bookings that look false.",
      },
    ],
  },
};
