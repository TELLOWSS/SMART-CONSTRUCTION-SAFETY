import test from 'node:test';
import assert from 'node:assert/strict';
import { monthKey, monthlyWorkers, laborTotal } from '../utils/monthlyAccounting.ts';
const worker = {id:'a',name:'테스트',role:'유도원',daysWorked:999,dailyRate:150000,bankAccountOwner:true,notes:'',rrn:'',address:''};
test('귀속월 외 공수 제외 및 소수 공수 유지',()=>{const r=monthlyWorkers([worker],{'2026-11-30':{a:9},'2026-12-01':{a:1},'2026-12-02':{a:0.5},'2027-12-01':{a:8}},monthKey(2026,12));assert.equal(r[0].daysWorked,1.5);assert.equal(laborTotal(r),225000);assert.equal(worker.daysWorked,999)});
test('출역 없는 근로자, 빈 데이터',()=>{assert.equal(monthlyWorkers([worker],{},'2026-12')[0].daysWorked,0);assert.equal(laborTotal([]),0)});
test('안전시설 인건비 포함 합계',()=>{const a=monthlyWorkers([worker],{'2026-12-03':{a:1}},'2026-12');const b=monthlyWorkers([{...worker,id:'b',dailyRate:200000}],{'2026-12-03':{b:2}},'2026-12');assert.equal(laborTotal([...a,...b]),550000)});
test('잘못된 공수로 NaN/음수 산출 방지',()=>{const r=monthlyWorkers([worker],{'2026-12-01':{a:-1},'2026-12-02':{a:NaN},'2026-12-03':{a:1}},'2026-12');assert.equal(r[0].daysWorked,1)});
test('해당 월에 확정된 일단가 우선 사용',()=>{const r=monthlyWorkers([{...worker,dailyRate:300000,dailyRateHistory:{'2026-11':120000,'2026-12':160000}}],{'2026-11-01':{a:2},'2026-12-01':{a:2}},'2026-11');assert.equal(laborTotal(r),240000)});
