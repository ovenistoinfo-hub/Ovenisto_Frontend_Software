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
