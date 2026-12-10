# Snack QA scripts (run from the snack folder; they start their own throw-away server on a free port)
`NODE_PATH=$(npm root -g) node snack-qa/qa-sweep.js` — every route as visitor / bad token / member / admin, hostile bodies: no 5xx, no hang, nothing open to visitors.
`LANGX=en|fr NODE_PATH=$(npm root -g) node snack-qa/qa-monkey.js` — every member page, button and open*/show* function in English or French: no errors, no stuck loader, no failed request.
`LANGX=en|fr NODE_PATH=$(npm root -g) node snack-qa/qa-flow.js` — buy (and 3 quick taps), withdraw through the page, treasure key, wallet, password changes, messages, wrong password.
`NODE_PATH=$(npm root -g) node snack-qa/qa-adminmonkey.js` — every admin tab and control.
`node snack-qa/qa-pub.js` — public routes, manifest icons, service worker and offline reload. `node snack-qa/qa-ref.js` — 25/3/2 commissions, buy limit, +225 number forms.
