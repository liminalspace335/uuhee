-- 외부 플랫폼 예약은 손님이 플랫폼에서 먼저 결제한다 → 결제방법 '플랫폼 선결제', 결제상태·최종결제 '카드완'
-- 이미 들어와 있는 플랫폼 건을 맞춘다. 환불 건은 건드리지 않는다. 여러 번 실행해도 안전하다.
update public.applications
   set pay_method = 'platform', pay_status = 'card_done'
 where channel in ('솜씨당','주말토리','탈잉','Klook','KKday','GetYourGuide','Viator')
   and coalesce(pay_status, '') <> 'deposit_refund'
   and status not in (7, 8);
select count(*) as 바뀐_뒤_플랫폼_선결제_건수 from public.applications where pay_method = 'platform';
