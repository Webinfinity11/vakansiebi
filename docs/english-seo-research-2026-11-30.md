# ინგლისური SEO კვლევა jobx.ge-სთვის (2026-11-30)

შიდა დოკუმენტია. საჯარო გვერდებზე კონკურენტების ხსენება არ უნდა იყოს. კონკურენტების ტექსტი არ არის გადაწერილი, მხოლოდ სტრუქტურაა აღწერილი.

## როგორ შეიკრიბა მონაცემები (რა არის რეალური და რა — დასკვნა)

| რა | წყარო | სტატუსი |
|---|---|---|
| Google-ის შედეგები | ბრაუზერიდან `google.com/search?...&gl=ge&hl=en`, თბილისის IP, 12 მოთხოვნა | რეალური მონაცემი |
| Google Autocomplete | `suggestqueries.google.com`, `gl=ge`, ~22 მოთხოვნა | რეალური, მაგრამ მხოლოდ რიგითობა, ციფრული მოცულობის გარეშე |
| კონკურენტების head (title, description, canonical, hreflang, H1, JSON-LD) | curl-ით, თითო მოთხოვნა პაუზებით | რეალური |
| ჩვენი ვაკანსიები | production ბაზა, მხოლოდ SELECT, `status='published'`, დუბლიკატის გარეშე, ვადა არ გასული | რეალური, 2026-11-30 |
| საძიებო მოცულობები (ციფრებით) | არ მოიძებნა: Keyword Planner/Trends/Ahrefs ხელმისაწვდომი არ იყო | **არ დადასტურებულა** |
| Search Console | ბრაუზერში გვერდი არ ჩაიტვირთა (ნავიგაცია გაიჭედა), მონაცემი არ წაკითხულა | **არ დადასტურებულა** |

WebSearch ხელსაწყო აშშ-ზეა მორგებული (მის შედეგებში Georgia-ს ამერიკული შტატი ერევა), ამიტომ SERP-ისთვის მხოლოდ `gl=ge` ბრაუზერის შედეგები გამოვიყენე.

## 1. მოკლე დასკვნა: პირდაპირი თარგმანი თუ ძიებაზე დაფუძნებული ტექსტი

**ძიებაზე დაფუძნებული ტექსტი.** მიმდინარე სათაურები (`Sales jobs in Tbilisi · Salary listed`) გრამატიკულად სწორია, მაგრამ ორი პრობლემა აქვს:

1. `· Salary listed`, `· No experience required` და მსგავსი დაბოლოებები ძიებაში არ ჩანს. ხალხი წერს `jobs in tbilisi`, `jobs in tbilisi for english speakers`, `part time jobs in tbilisi for students`, `it jobs tbilisi`, `accounting jobs tbilisi`.
2. `Georgia` მარტო არასაკმარისია: `jobs in georgia` ამერიკულ შტატსაც ეხება (`careers in georgia` → Amazon, Walmart, USPS). ამიტომ სათაურში უნდა იყოს `Tbilisi, Georgia`, ხოლო გვერდის ტექსტში `country of Georgia`.

მთავარი სიტყვაა **jobs** (არა vacancies და არა careers). `vacancies` გამოიყენება ქართულ საიტებზე და ნაწილობრივ ძიებაშიც (`vacancies in tbilisi`, `job vacancies in georgia`), ამიტომ ის გვრჩება აღწერაში და ვაკანსიების ღილაკებში. ეს არის ჩემი შეფასება მიღებული რიგითობიდან, არა ციფრული მოცულობიდან.

## 2. საკვანძო სიტყვების რუკა

სრული მანქანით წასაკითხი ცხრილი: `docs/english-seo-keywords-2026-11-30.json`. მოკლედ:

| გვერდის ტიპი | Title | H1 | ჩანაცვლებს |
|---|---|---|---|
| მთავარი `/en` | `Jobs in Georgia: Tbilisi, Batumi, Kutaisi \| JOBX` | `Jobs in Georgia` | `Jobs in Georgia` |
| ქალაქი | `Jobs in Tbilisi, Georgia: {N} Vacancies \| JOBX` | `Jobs in Tbilisi` | `Jobs in Tbilisi` + დაბოლოებები |
| კატეგორია + ქალაქი | `Sales Jobs in Tbilisi, Georgia: {N} Vacancies \| JOBX` | `Sales jobs in Tbilisi` | `Sales jobs in Tbilisi · Salary listed` |
| IT | `IT Jobs in Georgia: Developer and Tech Vacancies \| JOBX` | `IT jobs in Georgia` | `Technologies jobs…` |
| ნახევარი განაკვეთი | `Part-Time Jobs in Tbilisi, Georgia \| JOBX` | `Part-time jobs in Tbilisi` | `Part-time jobs…` |
| დამსაქმებლებისთვის `/en/business` | `Post a Job in Georgia \| JOBX for Employers` | `Post a job in Georgia` | თარგმანი (საძიებო მტკიცებულება სუსტია) |

აღწერის შაბლონი: `{N} current job vacancies in {City}, Georgia: {top 3 categories}. Compare salary, schedule and requirements. Updated daily.` ერთი წინადადება ციფრით, ქალაქით და სარგებლით.

**კატეგორიების ინგლისური სახელები** (Georgian label ≠ ის, რასაც ინგლისურად ეძებენ):
ტექნოლოგიები → *IT*; ფინანსები → *Finance and accounting* (`accounting jobs tbilisi` ჩანს ძიებაში); ლოჯისტიკა → *Logistics and driver*; მომსახურება → *Hospitality and customer service*; ადმინისტრაცია → *Office and administrative*; გაყიდვები → *Sales*; განათლება → *Teaching and education*; სამედიცინო → *Medical*. კატეგორია „სხვა“ ინგლისურად ინდექსაციას არ იმსახურებს.

**რიცხვი სათაურში.** კონკურენტები (findjobs.ge, LinkedIn, Glassdoor) რიცხვს სათაურში აწერენ. რიცხვი კლიკს ზრდის, მაგრამ ყოველდღე იცვლება. რეკომენდაცია: მხოლოდ ≥50 ვაკანსიიან გვერდებზე; დიდი ქალაქებისთვის დამრგვალებული (`7,800+`), რომ title არ „ბრუნავდეს“ ყოველ ჯერზე.

## 3. კონკურენტები (რეალურად წაკითხული head-ები)

| საიტი | EN URL | Title / H1 | hreflang / canonical | JSON-LD | შეფასება |
|---|---|---|---|---|---|
| **findjobs.ge** | `/en/vacancies/{city}/`, `/{category}/`, `/{city}/{category}/`, `/english/`, `/remote/`, `/part-time/`, `/students/`, `/no-experience/`, `/daily-pay/`; ვაკანსია `/en/vacancy/{id}-{slug}` | `Jobs in Tbilisi 2026: 5,215 vacancies, 73 new today` / H1 `Jobs in Tbilisi`; `Jobs for English speakers in Georgia 2026: 2,021 vacancies`; `Remote and online jobs, work from home 2026: 143 vacancies` | ka/en/ru/tr/az/uk + x-default; canonical საკუთარ თავზე | BreadcrumbList, ItemList; ვაკანსიაზე JobPosting | ყველაზე ახლო ნიმუში ჩვენთვის: ცალკე გვერდები ქალაქზე, პროფესიაზე, „ინგლისურზე“, დისტანციურზე; sitemap-ში ~190 ინგლისური landing URL. აღსანიშნავია: არ არის ქართული title ინგლისურ გვერდზე. **ეს ის საიტია, რომელიც ჩვენს ინგლისურ ნიშაზე პირდაპირ ეჯიბრება.** |
| **jobs.ge /en** | `/en/`, `/en/ads/`; ფილტრი query-ით (`?cid=6&lid=14`, `is_en=1`) | `JOBS.GE - Jobs,Competitions, Trainings`; ვაკანსიაზე `JOBS.GE - Sales Manager - Irao`; H1 არ არის | canonical/hreflang/JSON-LD **არ არის** | არ არის | ბრენდისა და ასაკის (1998) ხარჯზე ლიდერობს; ტექნიკურად სუსტია: ერთი და იგივე title, query-URL-ები. გვსწავლობს: ლიდერობა სუსტი SEO-თი შესაძლებელია, მაგრამ ჩვენ ბრენდი ჯერ არ გვაქვს. |
| **hr.ge /en** | `/en/...`; ქალაქი `/en/jobs-in/Tbilisi` ან `?l=["2"]` | ყველა ქალაქის გვერდს ერთი title აქვს (`HR.ge: vacancies, CV database`), H1 არ არის; ვაკანსია `Corporate Client Services Manager \| HR.ge`, H1 არის | სრული hreflang ka/en/hy/ru/x-default, canonical საკუთარზე | raw HTML-ში არ ჩანს | კარგია hreflang; ცუდია ერთნაირი title ყველა ქალაქზე და ID-იანი ქალაქის query. |
| **jobs.ss.ge** | `/en`, `/en/details/{slug}-{id}` | `jobs.ss.ge \| Employment, Vacancies, Resumes`, H1 ზოგადი | hreflang ka/en/x-default, canonical | არ ჩანს | სუსტი landing-ები, მაგრამ ვაკანსიის გვერდი კარგად სწორდება (`Call Center Agent` გამოდის ძიებაში). |
| **cv.ge /en** | `/en/` | `CV.ge Vacancies in Georgia \| CV.ge` | ka/en/hy/ru/x-default | არ ჩანს | ზოგადი. |
| **myjobs.ge** | `/en`, `/en/vacancy?categories=726&categories_title=IT` | title `MyJobs.ge`, აღწერა არ არის | hreflang არის; curl-ს `/en` რედირექტზე 404 დაუბრუნა | არ ჩანს | SERP-ში კატეგორიის query-გვერდი ხვდება, თუმცა ცუდი title-ით. |
| **awork.ge** | `/en/user/home` | `Awork - Find your Job here!` | hreflang, canonical `/en/user/home` | WebSite, Organization | ბრენდული; ძიებისთვის ვაკანსიის გვერდები არ დადასტურებულა. |
| **LinkedIn** (`ge.linkedin.com`) | `/jobs/jobs-in-tbilisi` | `Jobs Jobs in Tbilisi (1,000+ Open Roles)` (სიტყვა `Jobs` ორმაგია), H1 `1,000+ Jobs in Tbilisi` | hreflang არ არის, canonical არის | ItemList | რიცხვი title-ში და H1-ში; მათი შაბლონი ბევრ ძიებაში ჩანს. |
| **Indeed, Jooble, Careerjet** | — | ბოტებს ბლოკავს (403/ჩექი); ვერ წავიკითხე | — | — | მხოლოდ SERP-ის სათაურები: `Georgia, Tbilisi jobs in Georgia`, `Georgia, Tbilisi jobs in Remote`. |
| **Glassdoor** (SERP) | — | `3811 remote Jobs in Georgia, November 2026` | — | — | რიცხვი + თვე სათაურში (ახალი ამბის სიგნალი); აქ „Georgia“ შტატს ერევა. |
| **სხვები SERP-ში** | — | — | — | — | infobatumi.ge, jobox.ge (`Jobs in Batumi — New Open Positions`), crawljobs.com, expathub.ge (სტატია უცხოელებისთვის), iagora, mustakbil, MeetFrank, WeWorkRemotely, UNjobs. |

**რაც კარგად აკეთებენ:** hreflang ყველა ენაზე; ვაკანსიის გვერდზე H1 = პოზიციის სახელი; findjobs.ge-ზე ქალაქი×კატეგორია დამოუკიდებელი გვერდებია და ციფრი სათაურშია.
**რაც ცუდია:** ერთნაირი title ყველა გვერდზე (jobs.ge, hr.ge, cv.ge); query-URL-ები ID-ებით; canonical/JSON-LD არ აქვთ jobs.ge-ს.

**ჩვენი SERP-ის რეალობა (`gl=ge`).** `jobs in tbilisi`, `jobs in georgia`, `vacancies in tbilisi` — ყველგან პირველია jobs.ge, myjobs.ge, jobs.ss.ge, ბევრგან findjobs.ge, LinkedIn, hr.ge. jobx.ge ამ 12 ძიებიდან არცერთში არ ჩანდა პირველ გვერდზე. გამოდის, რომ ზოგად ქვესათაურებზე შეჯიბრი ძლიერ ბრენდებთან ხდება; რეალური შანსი კონკრეტული გვერდებია (`english speakers`, კატეგორია+ქალაქი, ბათუმი).

## 4. ახალი გვერდები: ვაკანსიების რაოდენობა და გადაწყვეტილება

ჩვენი ცოცხალი ვაკანსიები (production, 2026-11-30): **12,296**. ქალაქები: თბილისი 7,846; ბათუმი 673; ქუთაისი 396; რუსთავი 139; თელავი 87; ზუგდიდი 74; მარნეული 60; ოზურგეთი 59; ახალციხე 59; გორი 57; ფოთი 51. ქალაქის გარეშე 1,194, „საქართველო“ 322.

| გვერდი | მიმდინარე მარაგი | ძიების სიგნალი | გადაწყვეტილება |
|---|---|---|---|
| ქალაქი: თბილისი, ბათუმი, ქუთაისი | 7,846 / 673 / 396 | `jobs in tbilisi/batumi/kutaisi` Autocomplete-ში ყველგანაა | **GO** |
| სხვა ქალაქები (≥50) | 51–139 | ინგლისურ Autocomplete-ში არ ჩანს | **NO-GO ახლა** (ქართულად ექნებათ) |
| კატეგორია × ქალაქი ≥50 | თბილისი ~13 კატეგორია, ბათუმი 4 (გაყიდვები 211, მომსახურება 122, ადმინისტრაცია 86, ლოჯისტიკა 69), ქუთაისი 2 | პროფესიის ძიება `X jobs in tbilisi` ჩანს | **GO** ≥50-ზე, დანარჩენი noindex |
| IT | 135 ქვეყნად, 74 თბილისში | `it jobs tbilisi` ჩანს | **GO** (ერთი გვერდი ქვეყნად; თბილისისაც ზღურბლზეა) |
| `Jobs for English speakers` | ~1,527 ვაკანსია ითხოვს ინგლისურს; ~2,950 ახსენებს; მაგრამ ტექსტი ქართულია. ლათინური სათაური ~70, ნაწილი ტრანსლიტერაციაა („Sachiroa rusul…“) | ძლიერი: `jobs in tbilisi for english speakers` Autocomplete-ში მე-2 ადგილზეა; findjobs.ge-ს ცალკე გვერდი აქვს | **პირობითი GO**: მხოლოდ თუ ვაკანსიებს ექნებათ ინგლისური მოკლე აღწერა; წინააღმდეგ შემთხვევაში უცხოელი ქართულ ტექსტს ნახავს |
| Remote | ~53 რეალური დისტანციური რეჟიმით (ტექსტში ხსენება ~267, ბუნდოვანი) | ძლიერი კონკურენცია გლობალური საიტებისგან + შტატის ბუნდოვანება | **NO-GO** ინდექსზე; დარჩეს ფილტრად, გადახედვა 100+-ზე |
| Foreigners / visa | ტექსტში ~87 ხსენება | პასუხს expathub.ge, Facebook და UNjobs იღებენ, ეს უფრო სტატიის ტიპის თემაა | **NO-GO** ვაკანსიების გვერდად; შესაძლებელია მოგვიანებით ბლოგი |
| Part-time / students | არ გაიზომა | Autocomplete-ში ძალიან ძლიერია (`for students`) | **შესაძლოა GO** — ჯერ ვაკანსიები უნდა დაითვალოს |

## 5. ტექნიკური გაკვეთილები `/en`-ისთვის

- **hreflang:** კონკურენტები (hr.ge, cv.ge, findjobs.ge) უთითებენ ka/en + x-default; თითო გვერდი თავის წყვილზე. ჩვენც ასე: `/` ↔ `/en`, `/?category=…&city=…` ↔ `/en?category=…&city=…`, საკუთარი canonical-ით. x-default = ქართული გვერდი.
- **Canonical:** თითო გვერდი საკუთარ თავზე (არა ქართულზე), კონკურენტებიც ასე იქცევიან. query-ის პარამეტრები (გვერდის ნომერი, სორტირება) canonical-ში არ უნდა შევიდეს.
- **სტრუქტურირებული მონაცემები:** BreadcrumbList + ItemList landing-ზე; JobPosting ვაკანსიაზე (findjobs.ge-ს აქვს, jobs.ge/hr.ge/ss.ge-ს ნედლ HTML-ში არ ჩანს — ჩვენი უპირატესობა).
- **„Georgia“ გაორება:** title-ში ქალაქი + `Georgia` (`Tbilisi, Georgia`), H1-ში უბრალოდ ქალაქი, გვერდის პირველ აბზაცში `in the country of Georgia`; ბუნებრივი ფრაზა `jobs in georgia country` ძიებაშიც ჩანს.
- **URL:** findjobs.ge იყენებს სუფთა slug-ს (`/en/vacancies/tbilisi/sales/`); ჩვენი query-ფორმა (`/en?category=…&city=…`) მუშაობს, მაგრამ ასეთი სუფთა URL უკეთესი კონკურენტული ნიმუშია. გადაწყვეტილება მფლობელს/ტექნიკურ თრედს ეკუთვნის (იხ. 7).
- **განახლების სიგნალი:** `new today`, თვე/წელი სათაურში (Glassdoor, findjobs.ge).

## 6. რისკები და შემცირება

1. **თხელი გვერდები.** <50 ვაკანსიიან კომბინაციაზე `noindex` ან საერთოდ არ გენერირდეს; sitemap-ში მხოლოდ ≥50.
2. **ქართული სათაურები ინგლისურ გვერდზე.** ახლა ინგლისური გვერდის ბარათებზე ქართული ვაკანსიის სათაური ჩანს. ეს ორმაგი პრობლემაა: ინგლისურ ძიებაზე ტექსტი არ ემთხვევა, და მომხმარებელს არ ესმის. ვარიანტები: ლათინურ სათაურიან ვაკანსიებს ვაჩვენოთ პირველ რიგში; ქართულ სათაურებს მივაწეროთ მოკლე ინგლისური კატეგორია/ქალაქი; `English summary` ველი ვაკანსიაზე (მფლობელის გადაწყვეტილება).
3. **ტრანსლიტერაცია.** `Gvesachiroeba cxobeli` ტიპის სათაურები ლათინურია, მაგრამ ინგლისური არ არის — „ინგლისური სათაურის“ დათვლაში ნუ ჩაითვლება.
4. **დუბლირებული კონტენტი.** `/en` და ქართული ვერსია ერთი ვაკანსიის სხვადასხვა ენის გვერდებია; აუცილებელია ერთმანეთზე hreflang და საკუთარი canonical.
5. **ცარიელი ქალაქი.** 1,194 ცოცხალი ვაკანსიას ქალაქი არ აქვს და 322 „საქართველო“ — ქალაქის გვერდებზე არ მოხვდებიან; არ დავთვალოთ ისინი ქალაქის რიცხვში.
6. **რიცხვი სათაურში** შეიძლება მცდარი გახდეს, თუ ქეში განახლდება ნელა — დამრგვალება/ქეშის დრო ერთნაირი იყოს.

## 7. გადაწყვეტილებები, რომლებიც მხოლოდ მფლობელს ეკუთვნის

1. ვაკანსიებს დაემატოს თუ არა ინგლისური მოკლე აღწერა (ხელით/ავტომატურად)? ამაზეა დამოკიდებული `English speakers` გვერდი.
2. სუფთა URL-ები (`/en/jobs/tbilisi/sales`) თუ მიმდინარე query-ფორმა.
3. რიცხვი სათაურში (`7,800+`) თუ არა.
4. ჩავთვალოთ თუ არა უცხოელებისთვის ბლოგი/გზამკვლევი (ვიზა, სამუშაო ნებართვა — ერთი წყაროს მიხედვით 2026-03-01-დან ახალი წესია, **არ გადამოწმებულა**).
5. რომელი ენები: მხოლოდ ინგლისური თუ რუსულიც (findjobs.ge-ს 6 ენა აქვს).

## 8. წყაროები და შეზღუდვები

წყაროები (წაკითხული): jobs.ge/en, hr.ge/en (+ /en/search-posting, /en/jobs-in/Tbilisi, ვაკანსიის გვერდი), jobs.ss.ge/en (+ details), cv.ge/en, awork.ge/en, ge.linkedin.com/jobs/jobs-in-tbilisi, findjobs.ge/en/vacancies/{tbilisi,english,remote,it}/ და sitemap-pages.xml, Google SERP `gl=ge&hl=en`, Google Suggest `gl=ge&hl=en`, expathub.ge და სხვა SERP-ში ნანახი საიტები (სათაურები).

შეზღუდვები:
- ციფრული საძიებო მოცულობა არ არის (Trends/Keyword Planner/Ahrefs არ გამოვიყენე): მხოლოდ Autocomplete-ის რიგითობა.
- **Search Console არ წავიკითხე**: ბრაუზერის ნავიგაცია გაიჭედა, ანუ მფლობელის რეალური ინგლისური მოთხოვნები (იმპრესიები/კლიკები) არ ვიცი. ეს ყველაზე სასარგებლო დამატებითი მონაცემი იქნება.
- Indeed და Jooble ბოტებს ბლოკავს; Careerjet არ გაიხსნა; მათი title-ები მხოლოდ SERP-იდან.
- `JobPosting`-ის ნაკლებობა hr.ge/jobs.ge/ss.ge-ზე დადასტურებულია მხოლოდ ნედლ HTML-ში (ბრაუზერში JS-ით დამატებული ვერ ვნახე).
- SERP-ს ერთი დღის და ერთი IP-ის ანაბეჭდია, პერსონალიზებული (`Results are personalised`).
- ვაკანსიების „ინგლისურის მოთხოვნა“ დათვლილია სიტყვების regex-ით ტექსტში (`ინგლისურ`, `english`) — მიახლოებითია. დისტანციური ≈53 არის სამუშაო რეჟიმის ველით; სრულტექსტით ~267 (არაზუსტი).

## 9. დამატება: დამსაქმებლის გვერდის URL და სახელი (კონკურენტები)

წაკითხულია 2026-11-30, მთავარი გვერდების ნავიგაცია (curl) და findjobs.ge/awork.ge-ის დამსაქმებლის გვერდების head.

| საიტი | URL | ქართული ღილაკი/სათაური | ინგლისური ღილაკი |
|---|---|---|---|
| awork.ge | `/user/for-business` (ცალკე `/user/pricing`, `/user/auth/signup/business`) | ღილაკი `ბიზნესისთვის`; title `Awork ბიზნესისთვის - ვაკანსიის განთავსება და HR მართვა` | `For business`, `Add vacancy` |
| findjobs.ge | `/employers/`, `/en/employers/` (+ `/pricing/`); hreflang 6 ენაზე | `დამსაქმებლებს`; title `ვაკანსიის უფასოდ განთავსება საქართველოში \| findjobs.ge` | `For employers`, `Post a vacancy` |
| jobs.ss.ge | `/ka/create` | `განთავსება` | `Publish` (`/en/create`) |
| jobs.ge | `/ge/services/`, `/en/services/` | `გამოაქვეყნე` | `Publish` |
| myjobs.ge | **ქვედომენი** `hr.myjobs.ge` | `კომპანიის ანგარიში` | — |
| hr.ge, cv.ge | მთავარ გვერდზე დამსაქმებლის ცალკე გვერდის ბმული ვერ ვიპოვე (მხოლოდ `/companies`); აღწერაში `For employers: Publish vacancies` | `კომპანიები` | — |
| LinkedIn | ამ შემოწმებაში არ იკითხება | — | — |

**რეალური ძიების სიგნალი:** ქართულად `ვაკანსიის განთავსება` და `ვაკანსიის განთავსება უფასოდ` Autocomplete-ში ჩანს; ინგლისურად `post a job in georgia` / `post a vacancy in georgia` არაფერს იძლევა (`hire in tbilisi` = მანქანის/მძღოლის დაქირავება). ანუ ძიების მოთხოვნა არსებობს ქართულად და ფრაზა „განთავსება“ არის ის, რასაც ეძებენ.

**დასკვნა:** ერთიანი სტანდარტი არ არსებობს: `/business`-ის ტოლფასი awork-ის `for-business`-ია, ხოლო `employers` findjobs.ge-ს აქვს. ორივე ცალკე გვერდია და ორივე მუშაობს. URL-ის სიტყვას (`business` vs `employers`) ძიებაში განსხვავებული წონა დამადასტურებელი მონაცემით არ აქვს. **რეკომენდაცია: `/business` არ შევცვალოთ** (გადამისამართება, ხელახალი ინდექსაცია და დაბეჭდილი პოსტერები გვაქვს, მტკიცებულება კი სუსტია).

რაც ღირს გაკეთებას URL-ის შეცვლის გარეშე:
- ქართული title/H1 შეიცავდეს `ვაკანსიის განთავსება` (ან `ვაკანსიის განთავსება უფასოდ`, თუ ეს სიმართლეა ჩვენი ტარიფისთვის), რადგან ეს ძიებაშია. ღილაკის სახელი `ბიზნესისთვის` კონკურენტთან (awork) ემთხვევა, `დამსაქმებლებისთვის` ბუნებრივი ალტერნატივაა; ორივე მისაღებია.
- ინგლისური ღილაკი: `For employers` (findjobs.ge-ს ასეა და უფრო გასაგებია, ვიდრე `For business`); `/en/business` URL იგივე რჩება, title `Post a Job in Georgia | JOBX for Employers`.
- `/en/business` canonical საკუთარზე, hreflang `/business` ↔ `/en/business` (awork-ისა და findjobs.ge-ს მსგავსად).
- მხოლოდ თუ მფლობელი მაინც შეცვლის slug-ს: 301 `/business` → ახალზე და პოსტერზე QR/ბმულის შემოწმება; მე ამას არ ვურჩევ.
