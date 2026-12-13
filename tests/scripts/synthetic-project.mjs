// A made-up deal desk project for the backup and restore suites. Every name, codename, company, address and id here
// is invented. Project A is "the project that was backed up"; project B is a replacement project whose logins have
// the same usernames but different Supabase Auth user ids, as `npm run logins -- seed` (or `add`) would make them.

export const A = {
  ceo: "aaaaaaaa-0000-4000-8000-000000000001",
  cd1: "aaaaaaaa-0000-4000-8000-000000000002",
  cd2: "aaaaaaaa-0000-4000-8000-000000000003",
  gone: "aaaaaaaa-0000-4000-8000-000000000009",   // a login removed before the backup: still named in old rows
};
export const B = {
  ceo: "bbbbbbbb-0000-4000-8000-000000000001",
  cd1: "bbbbbbbb-0000-4000-8000-000000000002",
  cd2: "bbbbbbbb-0000-4000-8000-000000000003",
};

const T0 = "2026-11-02T09:00:00.000Z", T1 = "2026-11-20T15:30:00.000Z", T2 = "2026-12-01T10:15:00.000Z";
const ms = (iso) => Date.parse(iso);

/** The tables of project A, as `dump()` returns them (every column the migrations define). */
export function projectA() {
  return {
    profiles: [
      { id: A.ceo, username: "ceo", display_name: "CEO", role: "ceo", created_at: T0 },
      { id: A.cd1, username: "corpdev1", display_name: "A. Chen", role: "corpdev", created_at: T0 },
      { id: A.cd2, username: "corpdev2", display_name: "Ann Lee", role: "corpdev", created_at: T0 },
    ],
    deals: [
      { id: "d1", created_at: T0, updated_at: T2, updated_by: A.cd2, doc: {
        codename: "Project Harbor", target: "Calloway Insurance Co", type: "Acquisition", stage: "Diligence", lead: "A. Chen",
        teamIds: [A.cd1, A.cd2], bankerIds: ["b1"], ev: 310, createdAt: ms(T0), createdBy: A.cd1,
        updatedAt: ms(T2), updatedBy: A.cd2, updatedByName: "Ann Lee" } },
      { id: "d2", created_at: T0, updated_at: T1, updated_by: A.cd1, doc: {
        codename: "Project Lumen", target: "Tarrow Mutual", type: "MGA / program", stage: "LOI", lead: "Ann Lee",
        teamIds: [A.cd2, A.gone], bankerIds: [], ev: 95, createdAt: ms(T0), createdBy: A.gone,
        updatedAt: ms(T1), updatedBy: A.cd1, updatedByName: "A. Chen" } },
      { id: "d3", created_at: T0, updated_at: T1, updated_by: A.cd1, doc: {
        codename: "Project Summit", target: "Northwind Holdings", type: "Acquisition", stage: "Screening", lead: "M. Okafor",
        teamIds: [], bankerIds: ["b1"], createdAt: ms(T0), createdBy: A.cd1, updatedAt: ms(T1), updatedBy: A.cd1, updatedByName: "A. Chen" } },
    ],
    bankers: [
      { id: "b1", created_at: T0, updated_at: T1, updated_by: A.gone, doc: {
        name: "Sam Ortiz", firm: "Keel and Mast Partners", email: "sam.ortiz@example.test", createdAt: ms(T0),
        updatedAt: ms(T1), updatedBy: A.gone, updatedByName: "J. Lee" } },
    ],
    notes: [
      { id: "n1", created_at: T1, updated_at: T1, updated_by: A.cd1, doc: { kind: "Call", dealId: "d1", text: "Management call booked.", createdAt: ms(T1), authorId: A.cd1, authorName: "A. Chen" } },
      { id: "n2", created_at: T1, updated_at: T1, updated_by: A.ceo, doc: { kind: "Question", dealId: "d1", text: "What is the reserve position?", createdAt: ms(T1), authorId: A.ceo, authorName: "CEO" } },
      { id: "n3", created_at: T2, updated_at: T2, updated_by: A.cd2, doc: { kind: "Answer", dealId: "d1", replyTo: "n2", text: "Actuarial review due next week.", createdAt: ms(T2), authorId: A.cd2, authorName: "Ann Lee" } },
      { id: "n4", created_at: T0, updated_at: T0, updated_by: A.gone, doc: { kind: "Note", bankerId: "b1", text: "Met at a conference.", createdAt: ms(T0), authorId: A.gone, authorName: "" } },
      { id: "n5", created_at: T2, updated_at: T2, updated_by: null, doc: { kind: "Alert", dealId: "d1", text: "New opportunity alert sent to 1 person", to: ["ops.team@example.test"], count: 1, createdAt: ms(T2), authorId: A.cd1, authorName: "A. Chen" } },
    ],
    history: [
      { id: 1, tbl: "deals", record_id: "d1", op: "insert", changes: { doc: { codename: "Project Harbor" } }, changed_at: T0, changed_by: A.cd1 },
      { id: 2, tbl: "deals", record_id: "d1", op: "update", changes: { stage: { from: "LOI", to: "Diligence" } }, changed_at: T2, changed_by: A.cd2 },
      { id: 3, tbl: "bankers", record_id: "b1", op: "update", changes: { email: { from: null, to: "sam.ortiz@example.test" } }, changed_at: T1, changed_by: A.gone },
      { id: 4, tbl: "deals", record_id: "d9", op: "delete", changes: { doc: { codename: "Project Cedar" } }, changed_at: T1, changed_by: A.cd1 },
    ],
    settings: [
      { id: "links", created_at: T0, updated_at: T1, updated_by: A.cd2, doc: { lookupUrl: "https://lookup.example.test", updatedAt: ms(T1), updatedBy: A.cd2, updatedByName: "Ann Lee" } },
      { id: "alerts", created_at: T0, updated_at: T1, updated_by: A.cd1, doc: { recipients: [{ name: "Ops team", email: "ops.team@example.test" }], updatedAt: ms(T1), updatedBy: A.cd1, updatedByName: "A. Chen" } },
      { id: "tidy", created_at: T1, updated_at: T1, updated_by: A.cd2, doc: { dismissed: { "next/lead:d3": "f00d" }, updatedAt: ms(T1), updatedBy: A.cd2, updatedByName: "Ann Lee" } },
      { id: "watchlist", created_at: T0, updated_at: T2, updated_by: A.cd1, doc: {
        items: [{ id: "w1", name: "Harbor Light Re", what: "Small reinsurer", fol: [A.cd1, A.cd2], by: "A. Chen", notes: [{ d: "2026-11-20", by: "Ann Lee", t: "Owner may sell next year." }], v: 2 }],
        removed: [{ id: "w2", name: "Cedar Programs", fol: [A.cd2, A.gone], by: "Ann Lee", rm: { d: "2026-11-25", by: "A. Chen" }, v: 1 }],
        updatedAt: ms(T2), updatedBy: A.cd1, updatedByName: "A. Chen" } },
    ],
  };
}

/** Logins of the replacement project B: same usernames, new ids, display names as `npm run logins -- seed` sets them. */
export function projectBLogins() {
  return [
    { id: B.ceo, username: "ceo", display_name: "CEO", role: "ceo", created_at: "2026-12-10T08:00:00.000Z" },
    { id: B.cd1, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev", created_at: "2026-12-10T08:00:00.000Z" },
    { id: B.cd2, username: "corpdev2", display_name: "Corp Dev 2", role: "corpdev", created_at: "2026-12-10T08:00:00.000Z" },
  ];
}
