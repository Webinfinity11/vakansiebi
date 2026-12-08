#!/usr/bin/env bash
# Run personally in an interactive terminal. Each Vercel confirmation is yours.
# Prepared 2026-12-04: mail.jobx.ge A and DKIM already exist; cPanel is ready.
set -euo pipefail

if [[ ! -t 0 ]]; then
  echo 'გაუშვით პირადად ინტერაქტიულ ტერმინალში; დადასტურებები ავტომატური არ არის.' >&2
  exit 1
fi

echo '1/3: ახალ სერვერს ვაძლევთ გაგზავნის უფლებას; ძველი SPF დაშვება რჩება.'
vercel dns update rec_c3465279046835bfb7759a9c --scope infinity-solutions --value 'v=spf1 ip4:109.94.209.174 include:spf.improvmx.com ~all'

echo '2/3: შემომავალი ფოსტა გადადის mail.jobx.ge-ზე.'
vercel dns update rec_cbd35bb07c8458b3f2170cfa --scope infinity-solutions --value mail.jobx.ge. --mx-priority 10

echo '3/3: ვხსნით ძველი ImprovMX-ის სათადარიგო MX-ს. შენახული წერილები არ იშლება.'
vercel dns remove rec_cb4007ba191f07fc744baf95 --scope infinity-solutions

echo 'მიმდინარე ავტორიტეტული DNS ჩანაწერები:'
dig @ns1.vercel-dns.com jobx.ge MX +short
dig @ns1.vercel-dns.com jobx.ge TXT +short
echo 'დასრულების შემდეგ საჭიროა Gmail → info/hr → Gmail ასლების შემოწმება.'
