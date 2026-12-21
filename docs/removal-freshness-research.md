# წყაროზე წაშლილი ვაკანსიები: კვლევა და წინადადება (2026-12-08)

სტატუსი (განახლებული): შესწორება განხორციელდა და ლოკალურად დაიტესტა; **არ არის დადეპლოიებული**.
მოქმედი ქცევა აღწერილია `docs/new-only-scraping.md`-ში. გეგმისგან განსხვავება: პირველი 404 ინახება
`listing_hints.removalMissingAt`-ში (არა დროის ტოლობით), `liberty`-ს 90%-იანი ზღვარი არ დაემატა.
ქვემოთ მოცემული ცხრილები და patch-გეგმა შესწორებამდე მდგომარეობას ასახავს.

## მტკიცებულება (production, `BEGIN READ ONLY`, `statement_timeout=15s`)

```sql
-- სრული sweep, 14 დღე
SELECT source_id, count(*) n,
  count(*) FILTER (WHERE metrics->'removal_sweep'->>'complete'='true') complete,
  sum((metrics->'removal_sweep'->>'removed')::int) removed
FROM source_runs WHERE started_at>now()-interval '14 days' AND metrics ? 'removal_sweep' GROUP BY 1;
```
jobs: 12/12 სრული, 1073 მოხსნა. hr: 13-დან 12, 822 მოხსნა.

```sql
-- გაშვებები, 7 დღე
SELECT source_id, round(count(*)/7.0,1) runs_day,
  count(*) FILTER (WHERE status='success') ok, count(*) FILTER (WHERE status='partial') partial,
  count(*) FILTER (WHERE error LIKE '%Listing page%' OR error LIKE '%Pagination%') disc_warn
FROM source_runs WHERE started_at>now()-interval '7 days' AND run_kind='discovery' GROUP BY 1;
-- აქტიური ჩანაწერები და ვადები
SELECT i.source_id, count(*) active,
  count(*) FILTER (WHERE NULLIF(j.published->>'deadline','') IS NOT NULL) dated,
  count(*) FILTER (WHERE NULLIF(j.published->>'deadline','') IS NULL AND
    COALESCE(NULLIF(j.published->>'datePosted',''),to_char(j.created_at,'YYYY-MM-DD'))
      >= to_char((now() AT TIME ZONE 'Asia/Tbilisi')::date-30,'YYYY-MM-DD')) undated_visible
FROM source_items i JOIN jobs j ON j.id=i.job_id
WHERE j.status='published'
  AND COALESCE(i.error,'') !~ '^(Source returned HTTP (404|410)|Source vacancy unavailable)$'
GROUP BY 1;
-- ბოლო 24 საათში წაკითხული სიები
SELECT source_id, count(*) pages, sum(item_count) items
FROM source_discovery_pages WHERE observed_at>now()-interval '24 hours' GROUP BY 1;
```

| წყარო | აქტიური | უვადო, ხილული | გაშვება/დღე | სია 24სთ (გვერდი/ჩანაწერი) |
|---|---|---|---|---|
| jobs | 3641 | 0 | 2.3 | 3/930 |
| hr | 2852 | 0 | 2.3 | 7/625 |
| joob | 2839 | 1529 | 2.0 (13-დან 6 partial) | 2/142 |
| gancxadebebi | 2016 | 26 | 2.0 | 2/59 |
| myjobs | 464 | 0 | 2.3 | 2/30 |
| worknet | 436 | 0 | 1.7 | 2/187 |
| dk | 273 | 47 | 1.9 | 1/21 |
| awork | 185 | 0 | 1.1 | 1/245 |
| hrgov | 167 | 0 | 1.9 | 2/100 |
| infobatumi | 28 | 0 | 2.0 | 1/41 |
| liberty | 10 | 0 | 1.6 | 1/66 |
| mushebi | 3 | 0 | 1.1 | 1/3 |

ss: ბოლო 7 დღეში 6-ვე გაშვება წარუმატებელია, ბოლო sweep 2026-10-28.
უვადო 30 დღეზე ძველის დამალვა კოდშია (`lib/server/search-plan.ts`); live საიტზე არ შემოწმებულა.

## ხარჯი

- მოქმედი: hr/jobs sweep, დაახლოებით 50 listing მოთხოვნა დღეში, detail მოთხოვნა 0.
- დაუდეპლოიებელი diff: sweep იშლება; ბრმა როტაცია 200-მდე detail მოთხოვნა დღეში; jobs-ის ერთი წრე ~158 დღე.
- წინადადება: sweep უცვლელი; snapshot-ისთვის 0 დამატებითი listing მოთხოვნა; detail მხოლოდ კანდიდატებზე, არსებული ბიუჯეტიდან.

## უსაფრთხო მინიმალური patch

1. `worker/run.ts`: დაბრუნდეს `sweepRemovals`. `checkRemovals` გაეშვას მხოლოდ snapshot წყაროებზე.
   იმპორტის ლიმიტი ყოველთვის `limit - attempted`; `unknown` იმპორტს არ ანულებს.
2. `worker/removal-check.ts`: `removalQueueSql` აირჩიოს მხოლოდ `missing_since IS NOT NULL`
   (ბრმა როტაცია აღარ). ჯერ ერთხელ დადასტურებული და >=20სთ ძველი, შემდეგ ახალი კანდიდატები.
   ლიმიტი იგივე `min(10, ceil(batch/5))`, საერთო batch-სა და დროის ბიუჯეტში.
3. კანდიდატის მონიშვნა უკვე ჩამოტვირთული სიიდან (ახალი პატარა ფუნქცია იმავე ფაილში):
   - infobatumi: parser თავად ადარებს გვერდზე მითითებულ რაოდენობას;
   - liberty: დამოუკიდებელი რაოდენობა არ აქვს; საჭიროა წინა `item_count`-ის >=90% ზღვარი;
   - awork: sitemap, იგივე ზღვარი; სისრულე დასადასტურებელია, ჯერ მხოლოდ ლოგი (shadow).
   სიაში დაბრუნება ნიშანს შლის. 7 დღის განმავლობაში შემოწმებული ცოცხალი ხელახლა არ ინიშნება.
4. ორი detail დადასტურება მიგრაციის გარეშე: პირველი 404/410 ერთ UPDATE-ში წერს
   `missing_since=now(), last_checked_at=now()`. „ერთხელ დადასტურებული“ = ორი მნიშვნელობა ტოლია.
   მეორე 404/410 >=20სთ-ის შემდეგ ხსნის. `unknown` ცვლის მხოლოდ `last_checked_at`-ს:
   არაფერი იხსნება, ათვლა თავიდან იწყება, რიგის თავში ჩანაწერი აღარ რჩება.
   `unknown` იმ გაშვებაში აჩერებს მხოლოდ removal შემოწმებას.
5. დაცვა: `job_submissions` გამოირიცხოს მონიშვნაშიც და sweep-ის UPDATE-შიც; სხვა აქტიური წყარო იცავს ვაკანსიას.
6. ტესტები: sweep კვლავ იძახება; არასრული სია არ ნიშნავს; sitemap-ის ნახევარი არ ნიშნავს;
   unknown არ ხსნის და იმპორტს არ აჩერებს; ორი 404; native და სხვა წყარო დაცულია.

საზღვრის გარეთ: მიგრაციები, `scrape.yml`, ბიუჯეტები, calls ფაილები, phone suppression.

## სად ვერ გარანტირდება ავტომატური მოხსნა

- joob: სრული სია არ გვაქვს. day-archive გვერდები შესაძლო გზაა, მაგრამ pagination და სისრულე
  შეუმოწმებელია; ცალკე ეტაპი. ცარიელი ან 404 გვერდი მტკიცებულება არაა.
- gancxadebebi, dk: მხოლოდ 30-დღიანი დამალვა (მალავს, წყაროს წაშლას არ ადასტურებს).
- myjobs, worknet, hrgov: მხოლოდ deadline; ადრე წაშლილი ვადამდე რჩება.
- ss: წყარო გვბლოკავს. mushebi: საერთო careers გვერდი.
- jobs, hr: დამოკიდებულია სრული sweep-ის წარმატებაზე; 5-10%-იანი დასაშვები ცდომილება რჩება რისკად.

Conditional HTTP: `ETag` ჩანს awork-ზე, gancxadebebi-სა და joob-ზე; 304 არ გამოცდილა.
`ETag`-ის შენახვას მიგრაცია სჭირდება, მცირე სარგებლის გამო ახლა არ ღირს.
