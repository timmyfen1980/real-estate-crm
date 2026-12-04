// Social Media Templates — the fixed 1080×1350 designs every social
// post is built from (dark charcoal style; layout, logo position, team
// placement and footer never change — only the listing photos and
// details do).
//
// The LIST is shared: the Brand Images board renders it, and the
// lead-campaign create route validates a template key against it when
// a campaign is started from the board. The template MASTER IMAGES are
// per-account storage files (account-assets): the FC account's masters
// live in the shared brand/social-templates folder; every other
// account keeps its own set in <accountId>/brand/social-templates and
// sees the board only once its own masters exist there.
//
// goal / captureType are the lead-campaign defaults a draft started
// from the template begins with — the campaign's owner can delete and
// recreate if they wanted a different funnel; the design seed recorded
// on the campaign (creative.template) is what carries the choice.

export interface SocialTemplate {
  key: string;
  name: string;
  file: string;
  format: string;
  use: string;
  goal: string;
  captureType: string;
}

export const SOCIAL_TEMPLATES: SocialTemplate[] = [
  { key: 'open-house-cover', name: 'Open House Cover', file: 'tpl-open-house-cover.png', format: 'Carousel · slide 1', use: 'First image of every open house post. Generic on purpose — never carries an address, price or time.', goal: 'buyers', captureType: 'watch' },
  { key: 'open-house-listing', name: 'Open House Listing Slide', file: 'tpl-open-house-slide.png', format: 'Carousel · slide 2', use: 'The listing itself: photo set, price, address, specs and the open house day and time.', goal: 'buyers', captureType: 'watch' },
  { key: 'just-listed-hero', name: 'Just Listed — Hero', file: 'tpl-just-listed-1.png', format: 'Carousel · slide 1', use: 'New listing opener: price, address, specs and the swipe invite.', goal: 'buyers', captureType: 'watch' },
  { key: 'just-listed-interior', name: 'Just Listed — Interior Feature', file: 'tpl-just-listed-interior.png', format: 'Carousel · middle', use: 'Full-photo slide with one feature callout. Repeat for each room or feature worth showing.', goal: 'buyers', captureType: 'watch' },
  { key: 'team-closing', name: 'Team Closing Slide', file: 'tpl-team-closing.png', format: 'Carousel · last', use: 'Ends every listing carousel: the team, a price recap and the book-a-showing call to action.', goal: 'general', captureType: 'watch' },
  { key: 'just-listed-single', name: 'Just Listed — Single Image', file: 'tpl-just-listed-single.png', format: 'Single image', use: 'One-image version for when there is no carousel.', goal: 'buyers', captureType: 'watch' },
  { key: 'just-sold-hero', name: 'Just Sold — Hero', file: 'tpl-just-sold-1.png', format: 'Carousel · slide 1', use: 'Sold price and how fast it went. No client names without their permission.', goal: 'sellers', captureType: 'valuation' },
  { key: 'just-sold-story', name: 'Just Sold — Story', file: 'tpl-just-sold-2.png', format: 'Carousel · slide 2', use: 'How the sale came together, with the team. Fair framing when the buyer is also our client.', goal: 'sellers', captureType: 'valuation' },
  { key: 'new-price', name: 'New Price', file: 'tpl-new-price.png', format: 'Single or carousel · slide 1', use: 'Price change announcement. Never shows the old price struck through.', goal: 'buyers', captureType: 'watch' },
  { key: 'coming-soon', name: 'Coming Soon', file: 'tpl-coming-soon.png', format: 'Single image', use: 'Pre-listing teaser: area and home type only — no price, no address.', goal: 'buyers', captureType: 'watch' },
  { key: 'just-leased', name: 'Just Leased', file: 'tpl-just-leased.png', format: 'Carousel · slide 1', use: 'For lease deals: monthly rent, specs and the swipe invite.', goal: 'general', captureType: 'watch' },
  { key: 'market-update', name: 'Market Update', file: 'tpl-market-update.png', format: 'Single image', use: 'Monthly stats and rate-decision posts: three numbers, the team, and a what-it-means line.', goal: 'area', captureType: 'watch' },
  { key: 'testimonial', name: 'Testimonial', file: 'tpl-testimonial.png', format: 'Single image', use: 'Quote card for a client review. Also generated automatically in the Testimonials manager.', goal: 'sellers', captureType: 'valuation' },
  { key: 'announcement-closing', name: 'Announcement — Closing Slide', file: 'tpl-announcement.png', format: 'Carousel · page 2 / last · or single', use: 'The universal closing page: ends multi-slide posts (Just Sold, Market Update, announcements) — swap the headline and paragraph. Also works as a single announcement post.', goal: 'general', captureType: 'watch' },
];

export function findSocialTemplate(
  key: string
): SocialTemplate | undefined {
  return SOCIAL_TEMPLATES.find((t) => t.key === key);
}
