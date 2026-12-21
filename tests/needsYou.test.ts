import { describe, it, expect } from "vitest";
import { buildNeeds, filterNeeds, pillCounts, groupNeeds, subjectKey, ageTag, mailWhy, sanitizePill, effectivePill } from "@/lib/needsYou";

const NOW = Date.parse("2026-12-21T15:00:00Z");

const input = {
  tasks: [
    { id: "t1", title: "Update change of address", state: "overdue" as const, due: "2026-12-16T00:00:00.000Z" },
    { id: "t2", title: "Print ID cards", state: "today" as const },
    { id: "t3", title: "Regenerate token", state: "overdue" as const },
  ],
  mail: [
    { id: "m1", account: "primary" as const, subject: "Security alert", from: "Google <no-reply@accounts.google.com>", date: "2026-12-17T10:00:00Z", why: "high: security" },
    { id: "m2", account: "primary" as const, subject: "Security alert", from: "Google <no-reply@accounts.google.com>", date: "2026-12-18T10:00:00Z", why: "high: security" },
    { id: "m3", account: "primary" as const, subject: "RE: IRA Progress", from: "Kate <kate@example.com>", date: "2026-12-20T10:00:00Z", summary: "Reply on IRA eligibility", unseen: true },
  ],
  family: {
    lapsed: [{ id: "f1", title: "School winter form", dueISO: "2026-12-17", daysUntil: -4 }],
    dueSoon: [{ id: "f2", title: "Field trip payment", dueISO: "2026-12-23", daysUntil: 2 }],
    conflicts: [{ title: "Field trip payment" }, { title: "Field trip payment" }],
  },
};

describe("needsYou", () => {
  const items = buildNeeds(input, NOW);

  it("merges the same sender + subject into one mail row", () => {
    const mail = items.filter((i) => i.kind === "mail");
    expect(mail).toHaveLength(2);
    const sec = mail.find((m) => m.title === "Security alert")!;
    expect(sec.count).toBe(2);
    expect(sec.ids.sort()).toEqual(["m1", "m2"]);
    expect(sec.sub).toBe("Google · high: security");
    expect(sec.tag).toBe("4 D"); // the oldest message's age
  });

  it("puts new mail first and tags it NEW", () => {
    const g = groupNeeds(items).find((x) => x.kind === "mail")!;
    expect(g.items[0].title).toBe("RE: IRA Progress");
    expect(g.items[0].tag).toBe("NEW");
    expect(g.label).toBe("Mail · 3 asking for you");
  });

  it("counts pills and marks the ones holding something overdue", () => {
    const c = pillCounts(items);
    expect(c.all.n).toBe(7);
    expect(c.overdue).toEqual({ n: 3, urgent: true });
    expect(c.task).toEqual({ n: 3, urgent: true });
    expect(c.mail).toEqual({ n: 2, urgent: false });
    expect(c.family).toEqual({ n: 2, urgent: true });
  });

  it("filters by pill", () => {
    expect(filterNeeds(items, "overdue").map((i) => i.id)).toEqual(["task-t1", "task-t3", "family-f1"]);
    expect(filterNeeds(items, "family")).toHaveLength(2);
  });

  it("groups tasks overdue first with a header that says so", () => {
    const g = groupNeeds(items);
    expect(g.map((x) => x.kind)).toEqual(["task", "mail", "family"]);
    expect(g[0].label).toBe("Tasks · 2 overdue · 1 today");
    expect(g[0].items.map((i) => i.id)).toEqual(["task-t1", "task-t3", "task-t2"]);
    expect(g[2].label).toBe("Family · 1 past due · 1 this week");
  });

  it("family rows say past due and name trip conflicts", () => {
    const f = items.filter((i) => i.kind === "family");
    expect(f[0].tag).toBe("PAST DUE");
    expect(f[1].tag).toBe("DUE IN 2 D");
    expect(f[1].sub).toContain("2 trip conflicts while you're away");
  });

  it("an overdue task says how late", () => {
    expect(items.find((i) => i.id === "task-t1")!.sub).toBe("was due 2026-12-16 · 5 d late");
    expect(items.find((i) => i.id === "task-t3")!.sub).toBe("past its due date");
    expect(items.find((i) => i.id === "task-t2")!.sub).toBe("due today");
  });

  it("no family block (crew, store down) is no rows, not an error", () => {
    expect(buildNeeds({ tasks: [], mail: [], family: null }, NOW)).toEqual([]);
  });

  it("subjectKey strips reply prefixes and counters", () => {
    expect(subjectKey("RE: Fwd: Security alert (2)")).toBe("security alert");
  });

  it("ageTag and mailWhy", () => {
    expect(ageTag("2026-12-21T14:40:00Z", NOW)).toBe("20 M");
    expect(ageTag("2026-12-21T12:00:00Z", NOW)).toBe("3 H");
    expect(ageTag(undefined, NOW)).toBe("MAIL");
    expect(mailWhy({ id: "x", account: "primary", subject: "", from: "", why: "not triaged — AI off", summary: "a summary" })).toBe("a summary");
  });

  it("a remembered pill with nothing under it falls back to All", () => {
    expect(sanitizePill("bogus")).toBe("all");
    const c = pillCounts(buildNeeds({ tasks: input.tasks, mail: [], family: null }, NOW));
    expect(effectivePill("mail", c)).toBe("all");
    expect(effectivePill("task", c)).toBe("task");
  });
});
