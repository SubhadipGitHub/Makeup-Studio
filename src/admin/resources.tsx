import { Badge, cell, moneyCell, type CrudConfig, type Field, type Row } from './Crud';
import { COST_CATEGORY_LABEL, TASK_KIND_LABEL } from './ops';

const DONE_WHEN_SHORT: Record<string, string> = {
  artist_assigned: 'When an artist is assigned', advance_paid: 'When the advance is paid', paid_in_full: 'When paid in full',
  supplies_ready: 'When all supplies are bought', review_requested: 'When a review is requested', closed: 'When the booking is closed',
};

const reviewBadge = (r: Row) => (r.needs_review ? <Badge kind="review">Owner to confirm</Badge> : null);
const visibleBadge = (r: Row) => (r.visible ? <Badge kind="on">Visible</Badge> : <Badge kind="off">Hidden</Badge>);
const nameWithReview = (r: Row) => <>{r.name ?? r.title ?? r.question} {reviewBadge(r)}</>;

const lookRef: Field = { name: 'look_category_id', label: 'Look category', type: 'ref', ref: { table: 'look_categories', label: 'name' } };
const sortField: Field = { name: 'sort_order', label: 'Sort order', type: 'number' };
const needsReview: Field = { name: 'needs_review', label: 'Owner still to confirm', type: 'bool', help: 'Flag content that is a proposal. Shows on the dashboard until cleared.' };
const localName: Field = { name: 'name_local', label: 'Name (local language)', type: 'text', help: 'Shown only when local-language copy is switched on in Branding.' };

export const services: CrudConfig = {
  table: 'services', title: 'Services', singular: 'Service', area: 'services',
  description: 'Blank prices show “Price on enquiry”. Prices are only shown publicly when the Price display switch is on.',
  columns: [
    { key: 'name', label: 'Service', render: nameWithReview },
    { key: 'starting_price', label: 'Starting price', render: moneyCell('starting_price') },
    { key: 'duration_text', label: 'Duration' },
    { key: 'visible', label: 'Status', render: visibleBadge },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'slug', label: 'URL slug', type: 'slug', from: 'name', help: 'Leave blank to generate from the name.' },
    localName,
    { name: 'summary', label: 'Summary', type: 'textarea' },
    { name: 'description', label: 'Description', type: 'textarea' },
    { name: 'inclusions', label: 'Inclusions', type: 'list' },
    { name: 'duration_text', label: 'Duration', type: 'text', help: 'e.g. “On enquiry” or “About 2 hours”' },
    { name: 'starting_price', label: 'Starting price (₹)', type: 'money', perm: { area: 'prices', min: 3 } },
    { name: 'images', label: 'Images', type: 'images', help: 'Authentic photos only, with client permission.' },
    lookRef,
    { name: 'faq', label: 'Service FAQ', type: 'faq' },
    { name: 'visible', label: 'Visible on site', type: 'bool' },
    needsReview, sortField,
  ],
  defaults: { visible: true, inclusions: [], images: [], faq: [], duration_text: 'On enquiry', sort_order: 0 },
};

export const addOns: CrudConfig = {
  table: 'add_ons', title: 'Add-ons', singular: 'Add-on', area: 'services',
  columns: [
    { key: 'name', label: 'Add-on', render: nameWithReview },
    { key: 'service_id', label: 'Service', render: (r, m) => m.service_id?.[r.service_id] ?? '—' },
    { key: 'price', label: 'Price', render: moneyCell('price') },
    { key: 'visible', label: 'Status', render: visibleBadge },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    localName,
    { name: 'service_id', label: 'Service', type: 'ref', ref: { table: 'services', label: 'name' } },
    { name: 'price', label: 'Price (₹)', type: 'money', perm: { area: 'prices', min: 3 } },
    { name: 'visible', label: 'Visible', type: 'bool' }, needsReview, sortField,
  ],
  defaults: { visible: true, sort_order: 0 },
};

export const templates: CrudConfig = {
  table: 'package_templates', title: 'Package templates', singular: 'Package template', area: 'packages',
  description: 'Templates pre-fill the package builder. Default selections use option keys, e.g. {"events":["wedding"],"people":{"bride":1}}.',
  columns: [
    { key: 'name', label: 'Package', render: nameWithReview },
    { key: 'price', label: 'Price', render: moneyCell('price') },
    { key: 'featured', label: 'Featured on home' },
    { key: 'visible', label: 'Status', render: visibleBadge },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'slug', label: 'URL slug', type: 'slug', from: 'name' },
    localName,
    { name: 'description', label: 'Description', type: 'textarea' },
    { name: 'inclusions', label: 'Inclusions', type: 'list' },
    { name: 'price', label: 'From price (₹)', type: 'money', perm: { area: 'prices', min: 3 } },
    { name: 'default_selections', label: 'Default selections', type: 'json' },
    { name: 'featured', label: 'Featured on homepage', type: 'bool' },
    { name: 'visible', label: 'Visible', type: 'bool' }, needsReview, sortField,
  ],
  defaults: { visible: true, featured: false, inclusions: [], default_selections: { events: [], people: { bride: 1 } }, sort_order: 0 },
};

export const optionGroups: CrudConfig = {
  table: 'option_groups', title: 'Builder option groups', singular: 'Option group', area: 'packages',
  columns: [
    { key: 'name', label: 'Group' }, { key: 'key', label: 'Key' }, { key: 'type', label: 'Type' },
    { key: 'visible', label: 'Status', render: visibleBadge },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'key', label: 'Key', type: 'slug', from: 'name', help: 'Used in templates and rules. Do not change once in use.' },
    localName,
    { name: 'help_text', label: 'Help text', type: 'text' },
    { name: 'type', label: 'Type', type: 'select', required: true, options: [{ value: 'single', label: 'Single choice' }, { value: 'multi', label: 'Multiple choice' }, { value: 'counter', label: 'Counters (people)' }] },
    { name: 'visible', label: 'Visible', type: 'bool' }, sortField,
  ],
  defaults: { visible: true, type: 'single', sort_order: 10 },
};

export const options: CrudConfig = {
  table: 'options', title: 'Builder options', singular: 'Option', area: 'packages',
  orderBy: [{ column: 'group_id' }, { column: 'sort_order' }],
  description: 'Rules limit an option to certain events, e.g. {"events":["wedding","reception"]}. Leave {} for always.',
  columns: [
    { key: 'name', label: 'Option', render: nameWithReview },
    { key: 'group_id', label: 'Group', render: (r, m) => m.group_id?.[r.group_id] ?? '—' },
    { key: 'price', label: 'Price', render: (r) => (r.included ? 'Included' : moneyCell('price')(r)) },
    { key: 'visible', label: 'Status', render: visibleBadge },
  ],
  fields: [
    { name: 'group_id', label: 'Group', type: 'ref', required: true, ref: { table: 'option_groups', label: 'name' } },
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'key', label: 'Key', type: 'slug', from: 'name' },
    localName,
    { name: 'description', label: 'Description', type: 'text' },
    { name: 'price', label: 'Price (₹)', type: 'money', perm: { area: 'prices', min: 3 } },
    { name: 'included', label: 'Included (no extra charge)', type: 'bool' },
    { name: 'image_url', label: 'Image', type: 'image' },
    { name: 'rules', label: 'Rules', type: 'json' },
    { name: 'visible', label: 'Visible', type: 'bool' }, needsReview, sortField,
  ],
  defaults: { visible: true, included: false, rules: {}, sort_order: 0 },
};

export const looks: CrudConfig = {
  table: 'look_categories', title: 'Look categories', singular: 'Look', area: 'content',
  columns: [{ key: 'name', label: 'Look' }, { key: 'slug', label: 'Slug' }, { key: 'visible', label: 'Status', render: visibleBadge }],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'slug', label: 'URL slug', type: 'slug', from: 'name' },
    localName,
    { name: 'description', label: 'Description', type: 'textarea' },
    { name: 'description_local', label: 'Description (local language)', type: 'textarea' },
    { name: 'hero_image_url', label: 'Hero image', type: 'image', help: 'Optional. Otherwise the first portfolio photo of this look is used.' },
    { name: 'visible', label: 'Visible', type: 'bool' }, sortField,
  ],
  defaults: { visible: true, sort_order: 10 },
};

export const portfolio: CrudConfig = {
  table: 'portfolio_items', title: 'Portfolio & behind the scenes', singular: 'Photo', area: 'content',
  orderBy: [{ column: 'created_at', ascending: false }],
  filter: { field: 'kind', options: [{ value: 'portfolio', label: 'Portfolio' }, { value: 'behind_the_scenes', label: 'Behind the scenes' }] },
  banner: <div className="notice" style={{ marginBottom: 16 }}>Only authentic photos of real clients. A photo appears publicly only when <strong>client permission</strong> is ticked and it is <strong>not</strong> flagged as AI content. Never upload AI-generated images of people.</div>,
  columns: [
    { key: 'image_url', label: 'Photo', render: (r) => <img className="thumb" src={r.image_url} alt="" /> },
    { key: 'caption', label: 'Caption' },
    { key: 'look_category_id', label: 'Look', render: (r, m) => m.look_category_id?.[r.look_category_id] ?? '—' },
    { key: 'kind', label: 'Type', render: (r) => (r.kind === 'behind_the_scenes' ? 'Behind the scenes' : 'Portfolio') },
    { key: 'public', label: 'Public?', render: (r) => (r.visible && r.permission_granted && !r.ai_flag ? <Badge kind="on">Public</Badge> : r.ai_flag ? <Badge kind="off">AI — excluded</Badge> : !r.permission_granted ? <Badge kind="review">Needs permission</Badge> : <Badge kind="off">Hidden</Badge>) },
  ],
  fields: [
    { name: 'image_url', label: 'Photo', type: 'image', required: true },
    { name: 'kind', label: 'Type', type: 'select', required: true, options: [{ value: 'portfolio', label: 'Portfolio' }, { value: 'behind_the_scenes', label: 'Behind the scenes' }] },
    lookRef,
    { name: 'caption', label: 'Caption', type: 'text' },
    { name: 'caption_local', label: 'Caption (local language)', type: 'text' },
    { name: 'alt_text', label: 'Alt text (describe the photo)', type: 'text' },
    { name: 'permission_granted', label: 'Client permission granted', type: 'bool' },
    { name: 'ai_flag', label: 'Labelled as AI content (exclude)', type: 'bool' },
    { name: 'featured', label: 'Feature on homepage', type: 'bool' },
    { name: 'visible', label: 'Visible', type: 'bool' }, sortField,
  ],
  defaults: { kind: 'portfolio', visible: true, permission_granted: false, ai_flag: false, featured: false, sort_order: 0 },
};

export const pages: CrudConfig = {
  table: 'content_pages', title: 'Pages', singular: 'Page', area: 'content',
  orderBy: [{ column: 'slug' }],
  description: 'Body supports simple formatting: ## Heading, **bold**, *italic*, - list items, [link](https://…). Local-language text appears only when approved here AND switched on in Branding.',
  columns: [
    { key: 'title', label: 'Page', render: nameWithReview },
    { key: 'slug', label: 'URL', render: (r) => ['about', 'masterclass'].includes(r.slug) ? `/${r.slug}` : `/info/${r.slug}` },
    { key: 'state', label: 'State', render: (r) => <Badge kind={r.state}>{r.state}</Badge> },
    { key: 'local_approved', label: 'Local copy approved' },
  ],
  fields: [
    { name: 'title', label: 'Title', type: 'text', required: true },
    { name: 'slug', label: 'Slug', type: 'slug', from: 'title' },
    { name: 'body', label: 'Body', type: 'markdown' },
    { name: 'title_local', label: 'Title (local language)', type: 'text' },
    { name: 'body_local', label: 'Body (local language)', type: 'markdown' },
    { name: 'local_approved', label: 'Local-language copy approved by a native speaker', type: 'bool' },
    { name: 'state', label: 'State', type: 'select', required: true, options: [{ value: 'draft', label: 'Draft' }, { value: 'published', label: 'Published' }] },
    { name: 'show_in_footer', label: 'Link in footer', type: 'bool' },
    { name: 'seo_title', label: 'SEO title', type: 'text' },
    { name: 'seo_description', label: 'SEO description', type: 'textarea' },
    needsReview,
  ],
  defaults: { state: 'draft', local_approved: false, show_in_footer: false },
};

export const faqs: CrudConfig = {
  table: 'faqs', title: 'FAQs', singular: 'FAQ', area: 'content',
  columns: [{ key: 'question', label: 'Question', render: nameWithReview }, { key: 'topic', label: 'Topic' }, { key: 'visible', label: 'Status', render: visibleBadge }],
  fields: [
    { name: 'question', label: 'Question', type: 'text', required: true },
    { name: 'answer', label: 'Answer', type: 'textarea', required: true },
    { name: 'question_local', label: 'Question (local language)', type: 'text' },
    { name: 'answer_local', label: 'Answer (local language)', type: 'textarea' },
    { name: 'topic', label: 'Topic', type: 'select', options: [{ value: 'booking', label: 'Booking (shown on Book page)' }, { value: 'general', label: 'General' }, { value: 'masterclass', label: 'Masterclass' }] },
    { name: 'visible', label: 'Visible', type: 'bool' }, needsReview, sortField,
  ],
  defaults: { topic: 'general', visible: true, sort_order: 10 },
};

export const promotions: CrudConfig = {
  table: 'promotions', title: 'Promotions', singular: 'Promotion', area: 'promotions',
  orderBy: [{ column: 'created_at', ascending: false }],
  description: 'Banners appear at the top of the site between their start and end dates.',
  columns: [{ key: 'title', label: 'Title' }, { key: 'type', label: 'Type' }, { key: 'starts_at', label: 'Starts' }, { key: 'ends_at', label: 'Ends' }, { key: 'visible', label: 'Status', render: visibleBadge }],
  fields: [
    { name: 'title', label: 'Title', type: 'text', required: true },
    { name: 'body', label: 'Text', type: 'text' },
    { name: 'type', label: 'Type', type: 'select', required: true, options: [{ value: 'banner', label: 'Banner' }, { value: 'code', label: 'Promo code (future shop)' }] },
    { name: 'code', label: 'Code', type: 'text' },
    { name: 'starts_at', label: 'Starts', type: 'datetime' },
    { name: 'ends_at', label: 'Ends', type: 'datetime' },
    { name: 'visible', label: 'Published', type: 'bool' },
  ],
  defaults: { type: 'banner', visible: false },
};

export const reviews: CrudConfig = {
  table: 'reviews', title: 'Reviews', singular: 'Google review', area: 'reviews',
  orderBy: [{ column: 'created_at', ascending: false }],
  banner: (
    <div className="notice" style={{ marginBottom: 16 }}>
      Clients review a completed booking at <code>/review?ref=REFERENCE</code>. You can also add a review a client posted on Google: copy it word for word and paste its link (on Google, open the review → Share → Copy link).
      Only <strong>approved</strong> reviews with <strong>permission to publish</strong> appear on the site, and a photo only when the client agreed to show it. Never write or edit a review on a client's behalf.
    </div>
  ),
  defaults: { state: 'pending', permission_to_publish: true, photo_consent: false, rating: 5 },
  filter: { field: 'state', options: [{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }] },
  columns: [
    { key: 'photo_url', label: '', render: (r) => (r.photo_url ? <img className="thumb" src={r.photo_url} alt="" /> : null) },
    { key: 'text', label: 'Review', render: (r) => String(r.text).slice(0, 90) },
    { key: 'display_name', label: 'Name' },
    { key: 'rating', label: 'Rating', render: (r) => (r.rating ? '★'.repeat(r.rating) : '—') },
    { key: 'source', label: 'From', render: (r) => (r.source === 'google' ? <Badge kind="on">Google</Badge> : <Badge>Website</Badge>) },
    { key: 'permission_to_publish', label: 'Permission' },
    { key: 'state', label: 'State', render: (r) => <Badge kind={r.state}>{r.state}</Badge> },
  ],
  fields: [
    { name: 'state', label: 'Moderation', type: 'select', required: true, options: [{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }] },
    { name: 'display_name', label: 'Name as shown', type: 'text', required: true, help: 'As it appears on the review. First name and initial is enough.' },
    { name: 'rating', label: 'Stars', type: 'select', options: [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: '★'.repeat(n) })) },
    { name: 'text', label: 'Review, word for word', type: 'textarea', required: true },
    { name: 'source_url', label: 'Link to the review on Google', type: 'text', help: 'Needed for Google reviews. Starts https://maps.app.goo.gl/ or https://www.google.com/.' },
    { name: 'reviewed_on', label: 'Date posted', type: 'date' },
    { name: 'photo_url', label: 'Photo from the review', type: 'image', help: 'Only a real photo the client posted or sent, never an AI image.' },
    { name: 'photo_consent', label: 'Client agreed to show this photo', type: 'bool', help: 'Required to keep a photo. Ask the client first if they are in it.' },
    { name: 'permission_to_publish', label: 'Permission to publish', type: 'bool', help: 'Website reviews: set by the client. Google reviews are public, so this starts on.' },
  ],
};

export const artists: CrudConfig = {
  table: 'artists', title: 'Artists', singular: 'Artist', area: 'artists',
  orderBy: [{ column: 'created_at' }],
  description: 'Artists can be assigned to bookings. A public profile appears on “Our artists” only when both Public profile and Permission are on.',
  columns: [
    { key: 'name', label: 'Artist' }, { key: 'speciality', label: 'Speciality' },
    { key: 'user_id', label: 'Login', render: (r, m) => m.user_id?.[r.user_id] ?? <span className="muted">Not linked</span> },
    { key: 'public_profile', label: 'Public', render: (r) => (r.public_profile && r.permission_granted ? <Badge kind="on">Public</Badge> : <Badge>Private</Badge>) },
    { key: 'active', label: 'Active' },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'speciality', label: 'Role / speciality', type: 'text' },
    { name: 'contact', label: 'Contact (internal)', type: 'text' },
    { name: 'user_id', label: 'Linked admin user (Makeup Artist role)', type: 'ref', ref: { table: 'staff', label: 'email' } },
    { name: 'photo_url', label: 'Photo', type: 'image' },
    { name: 'bio', label: 'Bio', type: 'textarea' },
    { name: 'bio_local', label: 'Bio (local language)', type: 'textarea' },
    { name: 'public_profile', label: 'Show public profile', type: 'bool' },
    { name: 'permission_granted', label: 'Artist gave permission to publish', type: 'bool' },
    { name: 'active', label: 'Active', type: 'bool' },
  ],
  defaults: { active: true, public_profile: false, permission_granted: false },
};

const offBanner = <div className="notice" style={{ marginBottom: 16 }}>The <strong>Shop / products</strong> switch is <strong>Off</strong>. Products and orders are hidden from customers. This area is for preparation only.</div>;

export const products: CrudConfig = {
  table: 'products', title: 'Products & stock', singular: 'Product', area: 'products', banner: offBanner,
  orderBy: [{ column: 'created_at', ascending: false }],
  columns: [{ key: 'name', label: 'Product' }, { key: 'slug', label: 'Slug' }, { key: 'published', label: 'Published' }],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'slug', label: 'Slug', type: 'slug', from: 'name' },
    { name: 'description', label: 'Description', type: 'textarea' },
    { name: 'images', label: 'Images (real product photos)', type: 'images' },
    { name: 'gift_options', label: 'Gift options', type: 'json' },
    { name: 'published', label: 'Published', type: 'bool' },
  ],
  defaults: { published: false, images: [], gift_options: [] },
};

export const variants: CrudConfig = {
  table: 'product_variants', title: 'Product variants', singular: 'Variant', area: 'products', banner: offBanner,
  orderBy: [{ column: 'product_id' }],
  columns: [{ key: 'name', label: 'Variant' }, { key: 'product_id', label: 'Product', render: (r, m) => m.product_id?.[r.product_id] ?? '—' }, { key: 'shade', label: 'Shade' }, { key: 'price', label: 'Price', render: moneyCell('price') }, { key: 'stock', label: 'Stock' }],
  fields: [
    { name: 'product_id', label: 'Product', type: 'ref', required: true, ref: { table: 'products', label: 'name' } },
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'shade', label: 'Shade', type: 'text' },
    { name: 'price', label: 'Price (₹)', type: 'money', perm: { area: 'prices', min: 3 } },
    { name: 'stock', label: 'Stock', type: 'number' },
  ],
  defaults: { stock: 0 },
};

export const orders: CrudConfig = {
  table: 'orders', title: 'Orders', singular: 'Order', area: 'orders', banner: offBanner, canCreate: false, canDelete: false,
  orderBy: [{ column: 'created_at', ascending: false }],
  columns: [{ key: 'created_at', label: 'Placed' }, { key: 'payment_status', label: 'Payment' }, { key: 'fulfilment_status', label: 'Fulfilment' }, { key: 'tracking', label: 'Tracking', render: (r) => cell(r.tracking) }],
  fields: [
    { name: 'fulfilment_status', label: 'Fulfilment', type: 'select', required: true, options: ['placed', 'packed', 'shipped', 'delivered', 'returned', 'cancelled'].map((v) => ({ value: v, label: v })) },
    { name: 'tracking', label: 'Tracking', type: 'text' },
  ],
};

const opt = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));

export const supplyItems: CrudConfig = {
  table: 'supply_items', title: 'Supplies catalogue', singular: 'Item', area: 'procurement',
  orderBy: [{ column: 'category' }, { column: 'name' }],
  description: 'Products and costs you plan for bookings again and again. Picking one on a booking fills in the usual price and shop; you can still change them there.',
  filter: { field: 'category', options: opt(COST_CATEGORY_LABEL) },
  columns: [
    { key: 'name', label: 'Item' },
    { key: 'category', label: 'Category', render: (r) => COST_CATEGORY_LABEL[r.category] ?? r.category },
    { key: 'default_cost', label: 'Usual cost', render: moneyCell('default_cost') },
    { key: 'vendor', label: 'Vendor / shop', render: (r) => cell(r.vendor) },
    { key: 'active', label: 'Active' },
  ],
  fields: [
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'category', label: 'Category', type: 'select', required: true, options: opt(COST_CATEGORY_LABEL) },
    { name: 'unit', label: 'Unit', type: 'text', help: 'e.g. bottle, pack, trip, day' },
    { name: 'default_cost', label: 'Usual cost per unit (₹)', type: 'number' },
    { name: 'vendor', label: 'Usual vendor / shop', type: 'text' },
    { name: 'notes', label: 'Notes', type: 'textarea' },
    { name: 'active', label: 'Active', type: 'bool' },
  ],
  defaults: { category: 'makeup_products', active: true },
};

export const taskTemplates: CrudConfig = {
  table: 'task_templates', title: 'Standard tasks', singular: 'Standard task', area: 'tasks',
  orderBy: [{ column: 'sort' }],
  description: 'Every new booking gets these tasks. Due dates count from the event date or from the day the booking was created, and move with the event if it is rescheduled. Changes apply to bookings created from now on; “Add standard tasks” on a booking adds any it is missing.',
  columns: [
    { key: 'title', label: 'Task' },
    { key: 'offset_days', label: 'Due', render: (r) => `${r.offset_days === 0 ? 'On' : `${Math.abs(r.offset_days)} day${Math.abs(r.offset_days) === 1 ? '' : 's'} ${r.offset_days < 0 ? 'before' : 'after'}`} ${r.anchor === 'event' ? 'the event' : 'booking'}` },
    { key: 'done_when', label: 'Ticks itself off', render: (r) => (r.done_when ? DONE_WHEN_SHORT[r.done_when] : <span className="muted">No, tick by hand</span>) },
    { key: 'active', label: 'Active' },
  ],
  fields: [
    { name: 'title', label: 'Task', type: 'text', required: true },
    { name: 'kind', label: 'Type', type: 'select', required: true, options: opt(TASK_KIND_LABEL) },
    { name: 'anchor', label: 'Count the due date from', type: 'select', required: true, options: [{ value: 'event', label: 'The event date' }, { value: 'booking', label: 'The day the booking is created' }] },
    { name: 'offset_days', label: 'Days after (negative = before)', type: 'number', required: true, help: 'e.g. -3 for three days before the event, 0 for the day itself.' },
    { name: 'done_when', label: 'Tick off automatically', type: 'select', options: opt(DONE_WHEN_SHORT), help: 'Leave blank for tasks someone ticks by hand.' },
    { name: 'sort', label: 'Order', type: 'number' },
    { name: 'active', label: 'Active', type: 'bool' },
  ],
  defaults: { kind: 'general', anchor: 'event', offset_days: 0, sort: 100, active: true },
};
