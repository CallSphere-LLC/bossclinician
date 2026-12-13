import { describe,it,expect } from "vitest";
import { deadlinePlan } from "./deadlinePlan";
const plan=(d:string)=>deadlinePlan(550000,50000,"2027-06-08",new Date(d));
const days=(p:ReturnType<typeof plan>)=>p.schedule.slice(1).map(x=>x.dueAt.slice(0,10));
describe("deadline deposit schedules",()=>{
  it.each(["2026-10-21","2026-11-08","2026-11-09","2026-12-01","2026-12-08","2026-12-09","2026-12-12","2026-12-31","2027-01-05","2027-01-31","2027-05-20"])("collects exactly $5500 by June 8 for %s", date=>{
    const p=plan(date+"T12:00:00Z");
    expect(p.schedule[0].amountCents).toBe(50000);
    expect(p.schedule.reduce((a,b)=>a+b.amountCents,0)).toBe(550000);
    expect(p.schedule.at(-1)!.dueAt.slice(0,10)<= "2027-06-08").toBe(true);
    expect(p.schedule.every(x=>Number.isSafeInteger(x.amountCents))).toBe(true);
    for (let i=1;i<p.schedule.length;i++) expect(p.schedule[i].dueAt>p.schedule[i-1].dueAt).toBe(true);
  });
  it("gives a December deposit six monthly payments, January through June",()=>{
    for (const d of ["2026-12-01","2026-12-08","2026-12-09","2026-12-12","2026-12-31"]) {
      const p=plan(d+"T20:00:00Z");
      expect(p.installmentCount).toBe(7);
      expect(days(p).map(x=>x.slice(0,7))).toEqual(["2027-01","2027-02","2027-03","2027-04","2027-05","2027-06"]);
    }
    const p=plan("2026-12-12T20:00:00Z");
    expect(days(p)).toEqual(["2027-01-08","2027-02-08","2027-03-08","2027-04-08","2027-05-08","2027-06-08"]);
    expect(p.amountCents).toBe(83333); expect(p.finalInstallmentCents).toBe(83335);
    expect(p.chargeAnchorAt).toBe("2027-01-08T18:00:00.000Z");
  });
  it("keeps the deposit day when it is on or before the eighth",()=>{
    const p=plan("2026-12-05T20:00:00Z");
    expect(p.chargeAnchorAt).toBeNull();
    expect(days(p)[0]).toBe("2027-01-05"); expect(days(p).at(-1)).toBe("2027-06-05");
  });
  it("gives a January deposit five payments, February through June",()=>{
    expect(days(plan("2027-01-20T20:00:00Z"))).toEqual(["2027-02-08","2027-03-08","2027-04-08","2027-05-08","2027-06-08"]);
    expect(plan("2027-01-03T20:00:00Z").installmentCount).toBe(6);
  });
  it("includes June for November deposits either side of the eighth",()=>{
    expect(plan("2026-11-08T12:00:00Z").installmentCount).toBe(8);
    expect(plan("2026-11-09T12:00:00Z").installmentCount).toBe(8);
  });
  it("reads days in Pacific time and charges moved payments at 10 a.m. Pacific on the 8th",()=>{
    const pac=(iso:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles"}).format(new Date(iso));
    // Dec 12, 8:28 PM Pacific is already Dec 13 in UTC.
    const evening=plan("2026-12-13T04:28:00Z");
    expect(evening.schedule.slice(1).map(x=>pac(x.dueAt))).toEqual(["2027-01-08","2027-02-08","2027-03-08","2027-04-08","2027-05-08","2027-06-08"]);
    expect(evening.schedule.slice(1).every(x=>x.dueAt.endsWith("T18:00:00.000Z"))).toBe(true);
    // Dec 31, 11 PM Pacific is Jan 1 in UTC: still a December deposit.
    expect(plan("2027-01-01T07:00:00Z").installmentCount).toBe(7);
    // Dec 8, 5 PM Pacific (Dec 9 UTC) keeps its own day; June's payment is Jun 8 Pacific.
    const eighth=plan("2026-12-09T01:00:00Z");
    expect(eighth.chargeAnchorAt).toBeNull();
    expect(eighth.installmentCount).toBe(7);
    expect(pac(eighth.schedule.at(-1)!.dueAt)).toBe("2027-06-08");
  });
  it("refuses a schedule after its deadline",()=>expect(()=>deadlinePlan(550000,50000,"2027-06-08",new Date("2027-06-09"))).toThrow());
});
