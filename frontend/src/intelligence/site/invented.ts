/**
 * Details the person never gave, taken back out of a draft.
 *
 * A model asked for a kayak-hire page wrote "A solo red kayak", "A 4-hour guided adventure
 * exploring the coast and hidden coves" and "Launch from the dock": a colour, a length of time and
 * a place nobody mentioned. Those read as facts, so an owner can't trust the page. This step runs
 * after tidyCopy and keepSupportedFaq and before dataIssues, on every piece of copy a visitor
 * reads, and mends instead of failing the draft:
 *   - numbers and measures (counts, lengths of time, times of day, days, months, years, sizes,
 *     percentages) must be traceable to the person's words;
 *   - concrete specifics (colours, materials, features of the place, equipment, methods, staff),
 *     credentials, guarantees, history and praise must be words the person used;
 *   - stock lines any business could use go.
 * Everything the person typed is allowed, in any close form (plural, tense, capitals, "8am" or
 * "8 am", "half-day" or "half day", "two" or "2"). Their prices, phone numbers, emails and street
 * addresses are left to dataIssues, and are never cut out with a neighbouring slip.
 *
 * Mending, gentlest first: drop the word ("a red kayak" becomes "a kayak"), cut the phrase or
 * clause that carries it, drop the sentence. A field left with nothing falls back to a plain line
 * built from the person's own words, or goes when it is optional. The result is checked with the
 * strict parser; if anything is off, the draft is put back exactly as it came in.
 */
import { LIMITS } from '../contracts.ts'
import { EMAIL_RE, findPhones, PHONE_RE, PRICE_RE, type Constraint } from '../context.ts'
import { allText, KIND_RULES, parseDocument, POSTCODE_RE, semanticIssues, STREET_RE, type Item, type Section, type SectionKind, type SiteDocument } from './document.ts'

type Mode = 'word' | 'adverb' | 'claim'
type Family = 'detail' | 'filler'
interface Rule { re: RegExp; mode: Mode; family: Family; self: boolean; whole: boolean }
/** `whole`: the sentence exists to make this claim ("Cash only.", "Kids go free."), so the clause goes with it. */
interface Hit { start: number; end: number; text: string; mode: Mode; family: Family; self: boolean; range?: boolean; whole?: boolean }
type Span = [number, number]

/** `words` is a regex alternation. A match may sit beside a hyphen ("classic-style") but never
 *  inside a longer word. `self`: the phrase brings its own preposition, so a cut starts at it. */
const rule = (family: Family, mode: Mode, words: string, self = false, whole = false): Rule => ({ family, mode, self, whole, re: new RegExp(`(?<![A-Za-z0-9])(?:${words})(?![A-Za-z0-9])`, 'gi') })

// ───────── Word families ─────────

/** A colour word before one of these is a name, not a colour claim ("black belt", "green tea"). */
const NOT_A_COLOUR = 'belts?|tea|coffee|peppers?|beans?|rice|bread|sugar|wines?|tie|carpet|light|card|tape|flags?|list|friday|cab|pudding|board|chocolate|sauce|onions?|cabbage|lentils|curry|meat|cross|pages|fees|space|energy|fingers|thumb|cheese|goods|area|retrievers?|rule|hour|age|ticket|lining|service|standard|juice|peel|zest|berries|currants?|olives?|salmon|mullet|snapper|ale|lager|stout|salad|peas|apples?|grapes?|chill?i(?:es)?|gin|grapefruit|syrup|and white'
const COLOURS = `(?:(?:bright|dark|light|deep|pale|vivid|rich|soft|warm|cool|hot|sky|royal|baby|lime|forest|mint|jet)[- ])?(?:red|blue|green|yellow|purple|pink|black|white|gr[ae]y|brown|orange|golden|gold|silver|turquoise|teal|navy|crimson|scarlet|beige|ivory|maroon|violet|indigo|emerald|amber|bronze|colou?rful|multicolou?red|vibrant|pastel|neon|rainbow)(?!\\s+(?:${NOT_A_COLOUR})\\b)`
const MATERIALS = 'stone(?![- ]baked|[’\']s)|brick|timber|slate|wooden|oak|pine|mahogany|walnut|teak|marble|granite|leather|stainless(?:[- ]steel)?|steel|brass|copper|bamboo|linen|silk|velvet|suede|ceramic|porcelain|fib(?:re|er)glass|alumini?um|carbon[- ]fib(?:re|er)|chrome|wicker|rattan|cast[- ]iron|cashmere|wool(?:len)?|cotton|denim|satin|sterling|reclaimed|recycled|plastic|rubber|nylon|polyester|terracotta'
const METHODS = 'hand[- ]?(?:made|crafted|finished|stitched|cut|rolled|pulled|tied|poured|painted|thrown|built|sewn|picked|selected|pressed|carved|drawn|dyed|woven|blended|roasted|baked)|home[- ]?(?:made|cooked|baked|grown)|house[- ]made|fresh|farm[- ]fresh|locally[- ](?:sourced|roasted|grown|made|produced|owned|brewed|baked)|organic|free[- ]range|grass[- ]fed|wild[- ]caught|line[- ]caught|sustainabl[ey]|eco[- ]friendly|ethical|fair[- ]?trade|vegan|vegetarian|plant[- ]based|(?:gluten|dairy|nut|sugar|cruelty|chemical|toxin|paraben|smoke)[- ]free|halal|kosher|seasonal|artisan(?:al)?|small[- ]batch|slow[- ](?:cooked|roasted|baked|brewed|fermented)|wood[- ]fired|stone[- ]baked|char[- ]?grilled|flame[- ]grilled|cold[- ]pressed|single[- ]origin|all[- ]natural|natural|non[- ]toxic|hypoallergenic|bespoke|custom[- ]made|customi[sz]ed|made[- ]to[- ](?:measure|order)|tailor[- ]made|authentic|genuine|original|signature|unique|rustic|gourmet|homely|wholesome|nutritious|healthy'
const PRAISE = 'best(?! (?:to|if|way to|time to))|finest|greatest|top[- ](?:notch|tier|class|quality|rated|of[- ]the[- ]range)|(?<!-|\\b(?:to|the|on|from|at) )top(?! (?:up|of|to|off|it|left|right|floor|shelf|questions?|tips?))|first[- ]rate|first[- ]class(?! (?:is|are|was|will|free|on|at|of|in|with|starts?)\\b)|world[- ]class|high(?:est)?[- ]quality|quality|premium|luxur(?:y|ious)|deluxe|exclusive|elite|exceptional|outstanding|excellent|superb|superior|perfect|ideal|ultimate|unrivall?ed|unmatched|unbeatable|unparalleled|incomparable|amazing|incredible|fantastic|wonderful|awesome|great|stunning|beautiful|gorgeous|lovely|delightful|delicious|tasty|mouth[- ]?watering|scrumptious|irresistible|unforgettable|memorable|magical|breath[- ]?taking|spectacular|impressive|remarkable|extraordinary|impeccable|flawless|immaculate|pristine|spotless|cutting[- ]edge|state[- ]of[- ]the[- ]art|modern|stylish|sleek|elegant|sophisticated|chic|trendy|affordable|cheap(?:est)?|budget[- ]friendly|reasonabl[ey]|friendly|welcoming|inviting|relaxed|relaxing|comfortable|comfy|co[sz]y|laid[- ]back|peaceful|tranquil|serene|lively|buzzing|bustling|charming|quaint|hidden|secluded|scenic|picturesque|panoramic|idyllic|proven|expert|experienced|skilled|skil?lful|talented|gifted|knowledgeable|professional|speciali[sz]ed|dedicated|passionate|caring|careful|attentive|meticulous|precise|reliable|dependable|trusted|trustworthy|reputable|renowned|famous|well[- ](?:known|loved|established|equipped|stocked|appointed)|much[- ]loved|beloved|popular|favou?rite|leading|premier|fast|quick|speedy|rapid|swift|prompt|efficient|hassle[- ]free|stress[- ]free|worry[- ]free|fuss[- ]free|effortless|seamless|personali[sz]ed|tailored'
const HISTORY_WORDS = 'traditional|classic|classical|vintage|retro|timeless|old[- ](?:fashioned|school)|time[- ]hono(?:u)?red|time[- ]tested|tried[- ]and[- ]tested|long[- ](?:standing|established)|historic|iconic|legendary'
const CREDENTIAL_WORDS = 'award[- ]?winning|prize[- ]winning|certified|accredited|licen[sc]ed|registered|insured|bonded|vetted|approved|authori[sz]ed|qualified|trained|chartered|official|recogni[sz]ed|guaranteed|complimentary|(?<!feel )free(?! (?:to|time|from)\\b)|family[- ](?:run|owned|operated|friendly)|family|independent|owner[- ]operated|(?:pet|dog|kid|child|wheelchair)[- ]friendly|accessible|step[- ]free|air[- ]conditioned|heated|spacious|outdoor|indoor|open[- ]air|al fresco|on[- ]site|in[- ]house|same[- ]day|next[- ]day'
const HOW_OFTEN = 'daily|weekly|monthly|nightly|hourly|yearly|annual(?:ly)?|fortnightly'
const ADVERBS = 'expertly|professionally|carefully|meticulously|lovingly|passionately|perfectly|beautifully|flawlessly|proudly|truly|freshly|traditionally|authentically|conveniently|ideally|quickly|speedily|swiftly|promptly|efficiently|reliably|effortlessly|seamlessly|precisely|skilfully|skillfully|masterfully|exquisitely|impeccably|immaculately|uniquely|individually|personally|famously|exclusively|ethically|incredibly|exceptionally'

const PLACES = 'docks?|dockside|pier|jetty|slipway|pontoon|boathouse|quay(?:side)?|wharf|marina|harbou?r(?:side)?|beach(?:es|front|side)?|coves?|bays?|lagoon|estuary|coast(?:al|line)?|shore(?:line)?|sea(?:front|side)?|ocean|waterfront|waterside|riverside|riverbank|lakeside|lake|river|canal|creek|islands?|cliffs?|caves?|waterfalls?|reef|forest|woodland|woods|mountains?|hills?|hillside|valley|moors?|meadows?|countryside|trails?|routes?|views|vistas?|(?:sea|river|lake|city|mountain|harbou?r|garden) view|sunsets?|sunrise|wildlife|seals|dolphins|seabirds|landmarks?|scenery|landscape|city cent(?:re|er)|town cent(?:re|er)|downtown|high street|old town'
const WHERE = 'right in the heart of|in the heart of|at the heart of|around the corner|round the corner|just off|next door(?: to)?|next to|opposite|across (?:the road |the street )?from|nearby|nearest|near|close to(?! home)|close by|(?:just )?(?:a |an )?(?:short|quick|brief|easy) (?:walk|drive|stroll|ride|hop)(?: from| away)?|a stone[’\']s throw(?: from| away)?|(?:just |only )?(?:steps|minutes|moments|seconds|yards|met(?:re|er)s|miles|blocks|doors) (?:from|away)|walking distance|within (?:easy )?reach|easy to (?:find|reach|get to|spot)|easy access|easily accessible|centrally located|well[- ]connected|on the (?:corner|edge|outskirts|doorstep|banks?) of|overlooking|tucked away|nestled'
const FACILITIES = 'parking|car park|bike racks?|wi-?fi|(?<!baby |bridal |wedding )showers?|changing (?:rooms?|areas?|facilities)|lockers?|toilets?|restrooms?|washrooms?|gardens?|terraces?|patio|courtyard|rooftop|balcon(?:y|ies)|deck(?:ing)?|conservatory|fireplace|log fire|open fire|wood[- ]?burner|lounge|waiting (?:area|room)|seating|play (?:area|room)|playground|beer garden|function room|private (?:rooms?|dining|booths?|parking|garden|dock|beach|hire|events?|parties)|showroom|air[- ]conditioning|ramp|refreshments|facilities|amenities|premises|d[ée]cor|furnishings|ambien[ct]e|atmosphere|environment|vibes?|surroundings'
const EQUIPMENT = 'life ?jackets?|buoyancy aids?|safety (?:gear|equipment|kit|briefings?|talk|instructions?|checks?|standards?)|wetsuits?|helmets?|dry ?bags?|spray ?decks?|hot towels?|straight[- ]razors?|cut[- ]throat|clippers|equipment|gear|latest (?:technology|techniques|tools|trends|styles)|technology|techniques|local (?:ingredients|produce|suppliers?|farms?|farmers|growers|makers|artists|artisans|craftspeople|breweries|roasters)|from scratch|by hand|secret recipe|family recipes?|made (?:fresh|daily|to order|in[- ]house|on[- ]site|locally)'
const STAFF_WORDS = 'team|staff|crew|instructors?|our guides?|(?:expert|local|qualified|friendly|experienced) guides?|master (?:barbers?|bakers?|craftsm[ae]n|tailors?|brewers?|stylists?|chefs?)|(?:head|senior|junior|lead|resident|chief) (?:barber|chef|stylist|groomer|baker|mechanic|instructor|coach|therapist|tailor|florist|brewer|roaster|teacher|tutor|trainer|technician|engineer|plumber|electrician|photographer|gardener|cleaner|guide|barista|butcher|cook|designer)s?|apprentices?|our (?:founder|owner)s?|family business|family firm|husband[- ]and[- ]wife|father[- ]and[- ]son|mother[- ]and[- ]daughter|generations?|experts|expertise|professionals|specialists?|speciali[sz](?:es?|ing|ed) in|craftsmanship|craftsm[ae]n|artisans|know[- ]how'
const CREDENTIALS = '(?<!gift )certificat(?:e|es|ion|ions)|accreditations?|insurance|awards?|prizes?|medals?|michelin|rosettes?|(?:5|five)[- ]stars?|top[- ]rated|highly[- ]rated|best[- ]rated|rated|ratings?|reviews?|testimonials?|recommended|recommendations?|reputation|no\\.? ?1|number one|#1|voted|member of|gas safe|trustmark|checkatrade|health and safety|hygiene rating|food hygiene|dbs[- ]checked|background[- ]checked|qualifications?|credentials|standards'
const PROMISES = 'guarantees?|warrant(?:y|ies)|money[- ]back|satisfaction|no[- ]quibble|risk[- ]free|no[- ]obligation|obligation[- ]free|no hidden (?:fees|costs|charges|extras)|no (?:extra|additional) (?:costs?|charges?|fees?)|at no extra cost|free of charge|(?:are |is )?(?:provided|supplied)|(?:all|everything|is|are) included|included in the price|inclusive|all[- ]inclusive|refund(?:s|able)?|deposits?|cancellations?|discount(?:s|ed)?|special offers?|deals|loyalty (?:cards?|scheme|program(?:me)?|rewards?)|gift (?:cards?|vouchers?|certificates?)|vouchers?|on[- ]time|punctual|walk[- ]ins?|appointment only|by appointment|no appointment|appointments? (?:are |is )?(?:recommended|required|preferred|necessary|needed|essential|advised)|book(?:ing)? (?:in advance|ahead|early)|advance booking|booking (?:is )?(?:essential|recommended|required|advised)|pre[- ]?book(?:ing|ed)?|deliver(?:y|ies|s|ed|ing)?|take[- ]?away|take[- ]?out|click and collect|call[- ]?outs?|emergency|emergencies|out[- ]of[- ]hours|open late|late[- ]night|early[- ]bird|rain or shine|all[- ]weather|year[- ]round|all year(?: round)?|around the clock|round the clock'
const AUDIENCE = '(?:of |for )?all ages|all (?:skill |experience |fitness |ability )?levels|all abilities|all (?:shapes and )?sizes|all (?:hair |skin |coat )?types|all breeds|all budgets|all occasions|all tastes|every (?:age|level|ability|budget|occasion|breed|style|taste|need|shape|size)|any (?:age|level|ability|budget|occasion)|beginners?|first[- ]timers?|novices?|young and old|the whole family|all the family|group (?:bookings?|discounts?|rates?|sessions?|tours?|hire)|corporate|hen (?:parties|dos?)|stag (?:parties|dos?)|school (?:groups|trips)|suitable for|no experience (?:needed|necessary|required)'
const HISTORY = 'established|est\\.|founded|since (?:\\d{4}|we|day one|the (?:beginning|start|\\d))|years? of experience|years[’\']? experience|wealth of experience|years in (?:business|the trade|the industry|the game)|(?:for |over |more than |nearly |almost )+(?:[a-z]+ )?(?:years|decades|generations)|over the years|(?:an? )?decades?(?: of experience)?|of experience|passed down|handed down|heritage|traditions?|history|legacy|born and (?:bred|raised)'
const AMOUNTS = '(?:every|each) (?:single )?(?:morning|evening|night|day|week|weekend|month|year|hour|season)|(?:once|twice|[a-z]+ times) (?:a|per|every|each) (?:day|week|month|year)|hundreds|thousands|dozens|countless|numerous|several|multiple|endless|plenty of|loads of|lots of|tons of|(?:a |an )?(?:wide|huge|vast|broad|full|extensive|large) (?:range|variety|selection|array|choice|menu)'
const FOR_WHOM = '(?:perfect|ideal|great|suitable) for'

const FILLER = '(?:made|baked|cooked|crafted|served|built|done|prepared) with (?:love|care|pride|passion)|with love|track record|look(?:ing)? forward to|can[’\']?t wait to|gear you up|(?:got|have|has) you covered|look no further|welcome to our website|one[- ]stop[- ]shop|quality service|back on the road|pride ourselves|take (?:great |real )?pride|proud(?:ly)?|go(?:es|ing)? the extra mile|above and beyond|strive|aim to (?:please|provide|deliver|exceed|make)|exceed(?:s|ing)? (?:your |all )?expectations|peace of mind|rest assured|in (?:safe|good|capable|expert|the best) hands|you can (?:trust|count on|rely on|depend on)|trust us|count on us|rely on us|leave it to us|sit back|relax and enjoy|let us (?:take care|handle|do the)|take care of (?:the rest|everything|it all|you)|whether you(?:[’\']re| are| need| want| prefer| like)|no matter (?:what|how|the|your)|from start to finish|every step of the way|all your [a-z-]+ needs|your (?:every |individual |specific |unique )?needs?|something for everyone|locals and (?:visitors|tourists)|alike|mak(?:e|ing) memories|memories|hidden gem|best[- ]kept secret|see for yourself|won[’\']?t be disappointed|don[’\']?t miss|what are you waiting for|why wait|the difference|more than just|not just (?:a|an|another|about)|heart and soul|labou?r of love|home (?:away )?from home|feels? (?:right |truly )?at home|like (?:part of the )?family|part of the family|(?:the|our|your) (?:local )?community|here (?:for you|to help)|always (?:happy|ready|here|on hand|welcome)|happy to help|ready to help|on hand|at your service|treat yourself|you deserve|look (?:and feel )?your best|feel(?:ing)? (?:great|fresh|amazing|your best|like new|refreshed|confident|fantastic)|leave (?:looking|feeling)|walk out (?:looking|feeling)|new you|top to toe|a touch of|the art of|the joy of|the magic of|the beauty of|with a smile|put a smile on|smiles all round|good times|adventure awaits|awaits?|ready when you are|see you (?:soon|there|on the water)|dedicated to|committed to|commitment|dedication|passion(?: for)?|passionate about|we believe|our (?:mission|philosophy|promise|goal|aim|ethos|vision|values|motto|approach)|we understand|we know (?:that|how)|that[’\']s why|it[’\']s that simple|simple as that|no gimmicks|done right|the right way|as it should be|every (?:single )?time|each and every|time after time|day in,? day out|attention to detail|eye for detail|care and attention|patient and (?:careful|kind|gentle|friendly|caring|understanding)|(?:careful|kind|gentle|friendly|calm) and patient|patient with|personal (?:touch|service|attention|approach)|individual attention|customer (?:service|satisfaction|care|experience)|your satisfaction|(?:satisfied|happy|loyal|valued) (?:customers|clients|regulars)|our valued'

// Things a customer would act on. A sentence that makes one of these claims exists to make it, so
// its clause goes whole: "Cash only.", "Kids go free.", "We ship worldwide.", "Open till late."
const PAYING = 'payment (?:on the day|up ?front|in advance|on (?:completion|collection|delivery|arrival))|pay on (?:the day|completion|collection|delivery|arrival)|fixed[- ]prices?|no surprises|cash(?: only)?|cards?(?: only| payments?| accepted| taken)?|contactless|apple pay|google pay|paypal|bank transfers?|bacs|cheques?|card machine|payment plans?|instal?ments|pay (?:later|in instal?ments|on the day|(?:by|with) (?:card|cash|cheque|bank transfer|phone|direct debit))|no fix,? no fee|no win,? no fee|price[- ]match(?:ing)?(?: promise)?|price promise|lowest prices?|cheapest prices?'
const ACCESS = 'level access|step[- ]free|ramp(?:ed)? access|ground[- ]floor|wheelchairs?(?:[- ](?:access|accessible|friendly|users?))?|disabled access|(?:there is|there[’\']s|has|have|with) a lift|lift access|lifts|stairs|step[- ]free|ramps?|pushchairs?|buggies|prams|high ?chairs?|baby[- ]chang(?:e|ing)|(?:dogs?|pets?|children|kids|families|babies|toddlers) (?:are |is )?(?:very |always |most )?(?:welcome|allowed)|well[- ]behaved dogs?|no (?:dogs|pets|children|kids|smoking|under[- ]?\\d+s?)|(?:under|over)[- ]?\\d{1,2}s(?: only)?|(?:under|over)[- ](?:fives|eights|tens|twelves|sixteens|eighteens)(?: only)?|adults? only|age limit|minimum age|maximum age|all welcome|bring (?:all )?(?:our|my|your) own|byo[b]?'
const WHERE_EXACTLY = '(?:just |right )?(?:behind|beside|above|below|inside|outside|underneath) (?:the|our|a|an) [a-z]+(?: [a-z]+)?|upstairs|downstairs|(?:ground|first|second|third|top|1st|2nd|3rd) floor|basement|round the back|(?:at|to|round|around) the (?:rear|back|side|front)|(?:rear|side|back|front|main) (?:entrance|door|gate)|look (?:out )?for (?:the|our)|sign[- ]?posted|(?:in|by|at|near|opposite|next to|off|from) the (?:market(?: hall| square)?|roundabout|town hall|church|library|bridge|crossroads|traffic lights|seafront|precinct|arcade)|look (?:out )?for us|industrial estate|retail park|business park|trading estate|shopping cent(?:re|er)|post office|(?:train|bus|tube|railway) (?:station|stop)'
const HOW_FAR = 'nationwide|worldwide|uk[- ]wide|countrywide|internationally|overseas|surrounding (?:areas?|villages|towns)|and beyond|across the (?:uk|country|county|city|region|area|north|south)|ship(?:s|ping|ped)?|postage|by post|couriers?|collection(?: only)?|collect in person|pick[- ]?ups?|drop[- ]?offs?|home visits?|mobile service|post(?:s|ed)? (?:orders|it|them|your order) out|mail order'
const OFFERS = 'half[- ]price|half off|(?:two|2|three|3) for (?:one|1|two|2)|buy one,? get one(?: free)?|bogof|on us|on the house|pays? less|pay nothing|no charge|free of charge|(?:kids|children|under[- ]?\\w+) (?:eat|go|stay|ride|come) free|(?:is|are|goes|go|comes?|get one) free|for free|introductory (?:offer|price|rate)|special price|(?:student|pensioner|oap|nhs|military|senior|group|trade|loyalty|member) (?:discounts?|rates?|prices?)|sale now on|save (?:up to )?[$£€]?\\d+%?|happy hour|early[- ]bird'
const HOW_SOON = '(?:takes?|in) (?:just |only |a few |a matter of )?(?:seconds|minutes|moments)|minutes,? not hours|within (?:a|the) (?:day|week|hour)|next[- ](?:working |business )?day|(?:working|business) days?|booked up|weeks ahead|waiting list|ready (?:by|in|within|the same|the next|for collection)|within the hour|on the hour|every (?:half[- ])?hour|turnaround|tomorrow|same afternoon|same morning|straight away|right away|immediately|instantly|instant (?:quotes?|access)|on the spot|in no time|no waiting|no wait'
const SCHEDULE = '(?:open(?:s|ing)?|close[sd]?|shuts?|stay(?:s|ing)? open)(?: (?:till|until))? (?:late|early)|(?:till|until) late|late (?:on|opening|nights?)|evenings?|bank holidays?|public holidays?|christmas(?: day| eve)?|boxing day|new year[’\']?s?(?: day| eve)?|easter(?: sunday| monday)?|half[- ]term|school holidays|term[- ]time|closed for (?:lunch|the winter|the summer|the season)|lunch ?(?:hour|break)|all day|all night|24 hours|by arrangement|on request|day and night|after school|through lunch|lunchtimes?|midweek|weeknights?|mornings|afternoons|in (?:the )?(?:winter|summer|spring|autumn)|all (?:winter|summer)|seasonal(?:ly)?'
const MORE_CREDENTIALS = 'compliant|part p|as seen on(?: tv)?|as featured in|featured in|police[- ]checked|crb[- ]checked|the oldest|the only|the largest|the biggest|the first|the original|carbon[- ]neutral|zero[- ]waste|plastic[- ]free|veteran[- ]owned|woman[- ]owned|women[- ]owned|(?:public )?liability(?: cover| insurance)?|cover in place|courtesy cars?|all makes(?: and models)?|speciality|specialty|specialities|no\\.? ?1|number one|#1|biodegradable|recyclable|compostable|cruelty[- ]free|covered (?:up to|for)|put it right|make it right|beat any (?:quote|price)|not happy|we promise|customers come back|repeat customers|returning customers|what (?:our )?(?:customers|clients|people) say|testimonials?|shortlisted|nominated|finalists?|runners?[- ]up|of the year|national average|pass rates?|★+|⭐+'
const MORE_HISTORY = '(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth|\\d+(?:st|nd|rd|th)) (?:year|decade|generation|season|anniversary)|(?:first|second|third|fourth|fifth)[- ]generation|the (?:nineteen[- ])?(?:fifties|sixties|seventies|eighties|nineties|noughties)|(?:a )?quarter of a century|half a century|a century|centur(?:y|ies)|opened (?:our|its|their) doors|(?:years|decades|generations) ago|long ago|began (?:at|in|as|with|life)|started (?:out|life|at|in|as|with)|nicknamed|wood(?:[- ]fired)? ovens?|stone ovens?|clay ovens?'

const RULES: Rule[] = [
  rule('detail', 'claim', PAYING, false, true),
  rule('detail', 'claim', ACCESS, false, true),
  rule('detail', 'claim', WHERE_EXACTLY, true, true),
  rule('detail', 'claim', HOW_FAR, false, true),
  rule('detail', 'claim', OFFERS, false, true),
  rule('detail', 'claim', HOW_SOON, false, true),
  rule('detail', 'claim', SCHEDULE, false, true),
  rule('detail', 'claim', MORE_CREDENTIALS),
  rule('detail', 'claim', MORE_HISTORY),
  rule('detail', 'adverb', HOW_OFTEN),
  rule('filler', 'claim', FILLER),
  // Slogans that fall apart when one word is cut go whole.
  rule('filler', 'claim', 'where [a-z]+ meets [a-z]+|(?:quality|service|value|prices?) you can (?:trust|rely on|count on|afford)|every (?:single )?time|time after time', false, true),
  rule('filler', 'claim', FOR_WHOM, true),
  rule('detail', 'claim', WHERE, true),
  rule('detail', 'claim', PLACES),
  rule('detail', 'claim', FACILITIES),
  rule('detail', 'claim', EQUIPMENT),
  rule('detail', 'claim', STAFF_WORDS),
  rule('detail', 'claim', CREDENTIALS),
  rule('detail', 'claim', PROMISES),
  rule('detail', 'claim', AUDIENCE),
  rule('detail', 'claim', HISTORY),
  rule('detail', 'claim', AMOUNTS),
  rule('detail', 'word', COLOURS),
  rule('detail', 'word', MATERIALS),
  rule('detail', 'word', METHODS),
  rule('detail', 'word', HISTORY_WORDS),
  rule('detail', 'word', CREDENTIAL_WORDS),
  rule('filler', 'word', PRAISE),
  rule('filler', 'adverb', ADVERBS),
]

// ───────── The person's own words ─────────

/** Characters a claim can hide behind: zero-width and soft hyphens go, look-alike hyphens and
 *  full-width letters and digits become plain ones. */
export function plainChars(t: string): string {
  return t.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[\u2010\u2011\u2212]/g, '-').replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
}

/** British and American spellings count as the same word. */
const SPELL: Record<string, string> = { colour: 'color', colours: 'colors', coloured: 'colored', colourful: 'colorful', grey: 'gray', cosy: 'cozy', harbour: 'harbor', harbourside: 'harborside', centre: 'center', favourite: 'favorite', favourites: 'favorites', licence: 'license', licenced: 'licensed', fibre: 'fiber', fibreglass: 'fiberglass', aluminium: 'aluminum', honoured: 'honored', unrivalled: 'unrivaled', skilful: 'skillful', labour: 'labor' }
const SAME_NUMBER: Record<string, string> = { '1st': 'first', '2nd': 'second', '3rd': 'third', '4th': 'fourth', '5th': 'fifth', '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten', '11': 'eleven', '12': 'twelve', '16': 'sixteen', '18': 'eighteen', '21': 'twentyone' }
const spell = (w: string) => (SPELL[w] ?? SAME_NUMBER[w] ?? SAME_NUMBER[w.replace(/s$/, '')] ?? w).replace(/is(e|ed|es|ing|ation)$/, 'iz$1')
const wordsOf = (t: string) => t.toLowerCase().replace(/[’']s\b/g, '').match(/[a-z0-9]+/g) ?? []

/** Loose forms of a word: plural, tense, -ly, -al and friends. Used to tell whether the person
 *  mentioned a thing at all ("guided" mentions "guide", "bakery" mentions "baked"). */
function forms(word: string): string[] {
  const out = new Set([spell(word)])
  const add = (x: string) => { if (x.length >= 3) out.add(x) }
  for (let pass = 0; pass < 3; pass++) {
    for (const x of [...out]) {
      if (x.endsWith('ies')) add(`${x.slice(0, -3)}y`)
      if (x.endsWith('es')) add(x.slice(0, -2))
      if (x.endsWith('s') && !x.endsWith('ss')) add(x.slice(0, -1))
      if (x.endsWith('ed')) { add(x.slice(0, -2)); add(x.slice(0, -1)) }
      if (x.endsWith('ing')) { add(x.slice(0, -3)); add(`${x.slice(0, -3)}e`) }
      if (x.endsWith('ly')) add(x.slice(0, -2))
      if (x.endsWith('ally')) add(x.slice(0, -4))
      if (x.endsWith('al')) add(x.slice(0, -2))
      if (x.endsWith('ance') || x.endsWith('ence')) add(x.slice(0, -4))
      if (x.endsWith('ication')) add(`${x.slice(0, -7)}y`)
      if (x.endsWith('ation')) add(x.slice(0, -5))
      if (x.endsWith('y')) add(x.slice(0, -1))
      if (x.endsWith('e')) add(x.slice(0, -1))
      if (x.endsWith('i')) add(`${x.slice(0, -1)}y`)
      for (const end of ['ize', 'ist', 'er', 'or', 'ment', 'ness', 'ful']) if (x.endsWith(end)) add(x.slice(0, -end.length))
      if (/([a-z])\1$/.test(x)) add(x.slice(0, -1))
    }
  }
  return [...out]
}

/** Words that are only ever themselves: "parking" is not "park", "trained" is not "trainer". */
const OWN_FORM = /^(?:parking|seating|heating|decking|lighting|training|trained|trainer|welcoming|friendly|family|lovely|homely|early|only|daily|weekly|monthly|yearly|hourly|nightly|evening|morning|wedding|building|during)$/
/** The same word with another ending, for a claim word: plural, tense, -ing, -ly. Nothing wider,
 *  so "show" is not "shower", "car" is not "careful" and "Fred" is not "free". */
function near(word: string): string[] {
  const w = spell(word)
  const out = new Set([w])
  let base = w
  if (w.endsWith('ies') && w.length > 4) base = `${w.slice(0, -3)}y`
  else if (/(?:ss|x|z|ch|sh)es$/.test(w)) base = w.slice(0, -2)
  else if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w) && w.length > 3) base = w.slice(0, -1)
  out.add(base)
  if (OWN_FORM.test(base)) return [...out]
  const add = (x: string) => { if (x.length >= 4) { out.add(x); if (/([b-df-hj-np-tv-z])\1$/.test(x)) out.add(x.slice(0, -1)) } }
  if (base.endsWith('ied')) add(`${base.slice(0, -3)}y`)
  else if (base.endsWith('ed')) { add(base.slice(0, -2)); add(base.slice(0, -1)) }
  if (base.endsWith('ing')) { add(base.slice(0, -3)); add(`${base.slice(0, -3)}e`) }
  if (base.endsWith('ily')) add(`${base.slice(0, -3)}y`)
  else if (base.endsWith('ly') && base.length >= 7) add(base.slice(0, -2))
  if (base.endsWith('ier')) add(`${base.slice(0, -3)}y`)
  if (base.endsWith('iest')) add(`${base.slice(0, -4)}y`)
  for (const x of [...out]) for (const k of KIN_OF.get(x) ?? []) out.add(k)
  return [...out]
}

/** The same fact as another part of speech: "we specialise in" is "specialists in". */
const KIN: string[][] = ['specialize specialist specialism specializing specialized', 'certified certificate certification', 'qualified qualification', 'insured insurance', 'licensed license', 'registered registration', 'accredited accreditation', 'guarantee guaranteed', 'deliver delivery', 'experience experienced', 'award awarded', 'guide guided', 'organic organically', 'local locally', 'fresh freshly'].map(g => g.split(' '))
const KIN_OF = new Map<string, string[]>()
for (const group of KIN) for (const w of group) KIN_OF.set(w, group)

/** Small words that carry no claim of their own, ignored when checking a phrase. */
const SMALL = new Set('a an the of to and or for in on at by with from our your their my we you us it is are be as so very most more fully highly truly really all every each any no not can will ll re ve s t d that this than just only also too up out off own right great real whole behind beside above below inside outside underneath'.split(' '))

const ONES = 'one|two|three|four|five|six|seven|eight|nine'
const TEENS = 'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen'
const TENS = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety'
const NUMBER_WORD = `(?:(?:${TENS})(?:[- ](?:${ONES}))?|${TEENS}|${ONES})(?:\\s+(?:hundred|thousand))?|a\\s+(?:hundred|thousand)|(?:half\\s+a\\s+|a\\s+half\\s+|half\\s+|a\\s+)?dozen`
const WORD_VALUES: Record<string, number> = Object.fromEntries([...`zero|${ONES}|${TEENS}`.split('|').map((w, n) => [w, n] as [string, number]), ...TENS.split('|').map((w, n) => [w, (n + 2) * 10] as [string, number])])
/** Words that state a number without being one. They allow that number only where it says the
 *  same thing: "double kayak" allows "a kayak for two", not "two barbers". */
const QUANTITY_WORDS: Record<string, number> = { double: 2, twin: 2, pair: 2, couple: 2, tandem: 2, duo: 2, triple: 3, trio: 3 }
const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth']

function wordNumber(text: string): number | null {
  const t = text.toLowerCase().trim().replace(/\s+/g, ' ')
  if (/dozen$/.test(t)) return t.includes('half') ? 6 : 12
  const scale = /hundred$/.test(t) ? 100 : /thousand$/.test(t) ? 1000 : 1
  const base = t.replace(/\s*(?:hundred|thousand)$/, '')
  if (base === 'a') return scale
  let n = 0
  for (const part of base.split(/[- ]/)) {
    if (!(part in WORD_VALUES)) return null
    n += WORD_VALUES[part]
  }
  return n * scale
}
const canon = (digits: string) => String(parseFloat(digits.replace(/,/g, '')))

const UNITS = 'seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|nights?|weeks?|wks?|fortnights?|months?|years?|yrs?|decades?'
const QUANTITY = `\\d+(?:\\.\\d+)?|${NUMBER_WORD}|half\\s+an?|an?\\s+couple\\s+of|couple\\s+of|a\\s+few|few|several|an?`
/** A number may follow an abbreviation's full stop ("Approx.45 minutes"), never a decimal point. */
const DURATION = new RegExp(`(?<![A-Za-z0-9$£€,]|\\d\\.)(?:(${QUANTITY})\\s*(?:-|–|to|or)\\s*)?(${QUANTITY})(\\s+and\\s+a\\s+half)?[\\s-]*(${UNITS})(?![A-Za-z])(\\s+and\\s+a\\s+half)?`, 'gi')
const DAY_LENGTH = /(?<![A-Za-z0-9])(half|full|all|whole)[\s-](day|hour)(?![A-Za-z])|(?<![A-Za-z0-9])half\s+a\s+day(?![A-Za-z])|(?<![A-Za-z0-9])(hour|day|week|month|year)[\s-]long(?![A-Za-z])/gi

const dayLengthKey = (m: RegExpMatchArray) => {
  if (m[3]) return m[3].toLowerCase() === 'hour' ? '60m' : `1${({ day: 'd', week: 'w', month: 'mo', year: 'y' } as Record<string, string>)[m[3].toLowerCase()]}`
  const half = !m[1] || m[1].toLowerCase() === 'half'
  return (m[2] ?? 'day').toLowerCase() === 'hour' ? (half ? '30m' : '60m') : half ? '0.5d' : '1d'
}

/** A length of time in one comparable form: "90 minutes", "an hour and a half" and "1.5 hrs" all
 *  become "90m"; "half-day" and "half a day" become "0.5d". */
function durationKey(quantity: string, unit: string, plusHalf: boolean): string | null {
  const q = quantity.toLowerCase().replace(/\s+/g, ' ')
  const vague = /few|several/.test(q)
  let n = /^\d/.test(q) ? parseFloat(q) : /^half an?$/.test(q) ? 0.5 : /couple of$/.test(q) ? 2 : /^an?$/.test(q) ? 1 : vague ? 0 : wordNumber(q)
  if (n === null) return null
  if (plusHalf) n += 0.5
  const u = unit.toLowerCase()
  const [per, tag] = /^sec/.test(u) ? [1 / 60, 'm'] : /^min/.test(u) ? [1, 'm'] : /^(?:hour|hr)/.test(u) ? [60, 'm'] : /^day/.test(u) ? [1, 'd'] : /^night/.test(u) ? [1, 'n'] : /^(?:week|wk)/.test(u) ? [1, 'w'] : /^fortnight/.test(u) ? [2, 'w'] : /^month/.test(u) ? [1, 'mo'] : /^decade/.test(u) ? [10, 'y'] : [1, 'y']
  return vague ? `few${tag}` : `${Math.round(n * (per as number) * 1000) / 1000}${tag}`
}
/** The same length said in another unit: a year is 12 months, a week is 7 days. */
function sameLength(key: string): string[] {
  const m = key.match(/^([\d.]+)(mo|y|w|d)$/)
  if (!m) return [key]
  const n = Number(m[1])
  const round = (x: number) => Math.round(x * 1000) / 1000
  if (m[2] === 'y') return [key, `${round(n * 12)}mo`]
  if (m[2] === 'mo') return n % 12 === 0 ? [key, `${n / 12}y`] : [key]
  if (m[2] === 'w') return [key, `${round(n * 7)}d`]
  return n % 7 === 0 && n > 0 ? [key, `${n / 7}w`] : [key]
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DAY_SHORT: Record<string, number> = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, weds: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 }
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const MONTH_SHORT: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 }
const dayIndex = (w: string) => { const x = w.toLowerCase().replace(/\.$/, ''); const full = DAY_NAMES.indexOf(x.replace(/s$/, '')); return full >= 0 ? full : x in DAY_SHORT ? DAY_SHORT[x] : -1 }
const monthIndex = (w: string) => { const x = w.toLowerCase().replace(/\.$/, ''); const full = MONTH_NAMES.indexOf(x); return full >= 0 ? full : x in MONTH_SHORT ? MONTH_SHORT[x] : -1 }
const TWO_LETTER = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa']
const TWO_LETTER_DAYS = /(?<![A-Za-z])(Mo|Tu|We|Th|Fr|Sa|Su)\s?[-–]\s?(Mo|Tu|We|Th|Fr|Sa|Su)(?![A-Za-z])/g
const DAY_TOKEN = `(?:${DAY_NAMES.join('|')})s?|(?:${Object.keys(DAY_SHORT).join('|')})\\.?`
const MONTH_TOKEN = `${MONTH_NAMES.join('|')}|(?:${Object.keys(MONTH_SHORT).join('|')})\\.?`
const JOINS = 'to|through|thru|until|till|[’\']?til'
const TO = `\\s*(?:${JOINS}|-|–|—)\\s*`
const CLOCK = /(?<![A-Za-z0-9$£€:.])(\d{1,2})(?:[:.](\d{2}))?\s?(a\.?m\.?|p\.?m\.?)(?![A-Za-z])/gi
const CLOCK_24 = /(?<![A-Za-z0-9$£€:.])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g
const CLOCK_WORD = /(?<![A-Za-z])(noon|midday|midnight)(?![A-Za-z])/gi
const OCLOCK = /(?<![A-Za-z0-9])(\d{1,2})\s?o[’']?clock(?![A-Za-z])/gi
const HOUR_WORDS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve'
const HM = '(\\d{1,2})(?:[.:]([0-5]\\d))?'
/** Two bare hours joined as a range ("9-5", "10 til 4", "8 to 5.30"). */
const BARE_RANGE = new RegExp(`(?<![A-Za-z0-9.:$£€-])${HM}\\s*(?:${JOINS}|-|–|—)\\s*(?:${HM}(?!\\d|[.:-]\\d)|@|noon|midday|midnight)`, 'gi')
/** A bare hour after a word that makes it a time ("closes at 6", "till 8", "check-out by 11"). */
const LED_HOUR = new RegExp(`(?:(?:@|noon|midday|midnight)\\s*(?:${JOINS}|-|–|—)|(?<![A-Za-z])(?:opens?|closes?|shuts?|starts?|ends?|finish(?:es)?|until|till|[’']?til|from|by|at|before|after)(?:\\s+(?:at|around|about))?)\\s*(?:(\\d{1,2})(?:[.:]([0-5]\\d))?|(${HOUR_WORDS}))(?![A-Za-z0-9]|[.:-]\\d)`, 'gi')
/** After a bare hour, these keep it a time; any other word makes it a count ("from 5 people"). */
const TIME_FOLLOWS = new RegExp(`^[^\\S\\n]*(?:$|\\n|[^A-Za-z\\s]|(?:${DAY_TOKEN}|on|at|in the|at night|every|each|and|or|to|till|until|[’']?til|daily|sharp|onwards|except|closed|open|weekdays?|weekends?|during|for (?:lunch|dinner|breakfast)|noon|midday|midnight|a\\.?m|p\\.?m)(?![A-Za-z]))`, 'i')
const PART_OF_DAY = /^\s*(?:at night|in the (morning|evening|afternoon)|tonight)/i
const PAST_HOUR = new RegExp(`(?<![A-Za-z])(half past|(?:a )?quarter (?:to|past)|half)\\s+(\\d{1,2}|${HOUR_WORDS})(?![A-Za-z0-9])`, 'gi')
const MILITARY = /(?<![\d.:$£€])([01]\d|2[0-3])([0-5]\d)\s*(?:-|–|—|to)\s*([01]\d|2[0-3])([0-5]\d)(?!\d)/g
const PERCENT = new RegExp(`(?<![A-Za-z0-9.])(\\d+(?:\\.\\d+)?|${NUMBER_WORD}|a?\\s?hundred)\\s?(?:%|percent\\b|per cent\\b|pc\\b)`, 'gi')
const ALWAYS_OPEN = /(?<![A-Za-z0-9])(?:24\s?\/\s?7|24[- ]hours?(?:\s+a\s+day)?|(?:7|seven)\s+days(?:\s+a\s+week)?|every\s+day\s+of\s+the\s+week|open\s+(?:daily|every\s+day|all\s+week))(?![A-Za-z])/gi
/** Number words inside a figure of speech are not counts. */
const IDIOMS = /(?<![A-Za-z])(?:(?:two|four)[- ]wheel(?:s|ed|er|ers)?|four[- ](?:legs|legged|paws|walls)|one[- ](?:on|to)[- ]one|one[- ]stop|one of a kind|one by one|one at a time|one or two|a thing or two|nine to five|second to none|a thousand words)(?![A-Za-z])/gi
const NUMBER = /(?<![A-Za-z0-9,]|\d\.)\d+(?:,\d{3})*(?:\.\d+)?(?:[A-Za-z%°+]+)?/g
const COUNT_WORD = new RegExp(`(?<![A-Za-z0-9-])(?:(?:${TENS})(?:[- ](?:${ONES}))?|${TEENS}|two|three|four|five|six|seven|eight|nine)(?:\\s+(?:hundred|thousand))?(?![A-Za-z])|(?<![A-Za-z])a\\s+(?:hundred|thousand|dozen)(?![A-Za-z])|(?<![A-Za-z])(?:half\\s+a\\s+|a\\s+half\\s+|half\\s+)?dozen(?![A-Za-z])`, 'gi')
const MEASURE = /^\s?(?:miles?|km|kilomet(?:re|er)s?|met(?:re|er)s?|feet|foot|ft|yards?|inch(?:es)?|acres?|lit(?:re|er)s?|grams?|kg|kilos?|pounds?|lbs?|ounces?|oz|ml|cm|mm|sq(?:uare)?\s?(?:ft|feet|m|met(?:re|er)s?)|stars?|times)(?![A-Za-z])/i
const COMMON_CAPS = /^(?:FAQ|FAQS|DIY|BBQ|USA|VIP|DVD|PDF|ATM|AND|THE|FOR|NEW|NOW|YES|NOT|ALL|OUR|YOU|RSVP|ASAP|FREE|OPEN|CALL|BOOK)$/
/** Before "an hour" these make it a length of time rather than a rate ("$25 an hour"). */
const TAKES = /(?:\b(?:within|about|around|under|over|just|only|takes?|lasts?|allow|than|nearly|almost|every|after)\s+)$/i
/** Before "an hour" these make it a rate: "$25 an hour", "£95 a night", "per day". */
const RATE = /(?:[$£€]\s?[\d.,]+|\d\s?(?:p|dollars?|pounds?|euros?)|\bper|\beach)\s*$/i

const NEGATION = /(?<![A-Za-z])(?:no|not|never|without|none|neither|nor|cannot|(?:ca|do|does|did|is|are|was|wo|would|have|has|should)n[’']?t)(?![A-Za-z])/i
/** Words said about the website being asked for, not about the business ("a free website"). */
const ABOUT_THE_SITE = /(?<![A-Za-z])(?:an?|the|my|our|this|that|one)\s+(?:[A-Za-z-]+\s+){0,3}?(?:web ?sites?|web ?pages?|landing pages?|home ?page)(?![A-Za-z])(?:\s+(?:to|that|which|should|must|will|needs? to)\s+[a-z]+)?|(?<![A-Za-z])(?:make|build|create|need|want|like|design|get|do)(?: me| us)?\s+(?:an?|the|my|our)\s+(?:[A-Za-z-]+\s+){0,3}?(?:site|page)(?![A-Za-z])(?:\s+(?:to|that|which|should|must|will|needs? to)\s+[a-z]+)?/gi
/** A verb that tells the builder what to do ("please include the phone number at the top"). */
const TO_THE_BUILDER = /(?:^|[.!?;\n]\s*|,\s+|\s+and\s+)(?:(?:please|also|then|can you|could you|make sure (?:to|you)|don[’']?t forget to|i(?:[’']d| would) like (?:you )?to|i (?:want|need) (?:you )?to)\s+)*(?:include|add|put|show|use|mention|write|list|feature|display|highlight)(?![A-Za-z])/gi
const STREET_TYPES = 'Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Way|Drive|Dr|Place|Pl|Square|Sq|Boulevard|Blvd|Court|Ct|Terrace|Close|Crescent|Row|Parade|Hill|Walk|Gardens|Grove|Mews|Yard|Arcade|Highway|Hwy|Parkway|Pkwy'
const NAMED_STREET = new RegExp(`(?<=\\b(?:on|at|in|off|along|down|near|from)\\s+)(?:[A-Z][A-Za-z'’-]+\\s+){1,3}(?:${STREET_TYPES})\\b`, 'g')

/** The person's fact said another everyday way. When their words match the first pattern, a draft
 *  may use any wording in the second. */
const SAME_THING: Array<[RegExp, string]> = [
  [/\bby hand\b|\bhand[- ]?made\b/i, 'hand[- ]?made|made by hand|by hand'],
  [/\b(?:made|baked|cooked|prepared) at home\b|\bhome[- ]?(?:made|baked|cooked)\b/i, 'home[- ]?(?:made|baked|cooked)|(?:made|baked|cooked) at home'],
  [/\b(?:a|per|each|every) year\b|\byearly\b|\bannual(?:ly)?\b/i, 'annual(?:ly)?|yearly|(?:a|per|each|every) year'],
  [/\b(?:a|per|each|every) month\b|\bmonthly\b/i, 'monthly|(?:a|per|each|every) month'],
  [/\b(?:a|per|each|every) week\b|\bweekly\b/i, 'weekly|once a week|(?:a|per|each|every) week'],
  [/\b(?:a|per|each|every) day\b|\bdaily\b/i, 'daily|(?:a|per|each|every) day'],
  [/\b(?:an|per|each|every) hour\b|\bhourly\b/i, 'hourly|(?:an|per) hour'],
  [/\b(?:a|per|each|every) night\b|\bnightly\b/i, 'nightly|(?:a|per) night'],
  [/\bfortnight(?:ly)?\b|\bevery (?:two|2|other) weeks?\b/i, 'fortnightly|every (?:two|2|other) weeks?|once a fortnight|every fortnight'],
  [/\bdogs?\b[^.!?\n]{0,24}\b(?:welcome|allowed|friendly)\b|\b(?:welcome|allow)\b[^.!?\n]{0,12}\bdogs?\b|\bbring (?:your|the) dogs?\b/i, 'dog[- ]friendly|dogs? (?:are |is )?(?:very |always )?(?:welcome|allowed)'],
  [/\b(?:kids?|child(?:ren)?)\b[^.!?\n]{0,24}\b(?:welcome|allowed|friendly)\b/i, '(?:kid|child)[- ]friendly|(?:kids|children) (?:are )?(?:very |always )?(?:welcome|allowed)'],
  [/\bfamil(?:y|ies)\b[^.!?\n]{0,24}\b(?:welcome|friendly)\b/i, 'family[- ]friendly|families (?:are )?(?:very |always )?welcome'],
  [/\bwheelchair[- ](?:access|accessible|friendly)\b|\baccessible\b|\bdisabled access\b/i, 'wheelchair[- ](?:accessible|friendly|access)|accessible|disabled access'],
  [/\ball year\b|\byear[- ]round\b/i, 'all[- ]year(?:[- ]round)?|year[- ]round'],
  [/%\s*off\b|\bpercent off\b|\bper cent off\b|\bdiscount/i, 'discount(?:s|ed)?'],
  [/\b24\s?\/\s?7\b|\b24 hours\b/i, '24\\s?/\\s?7|24 hours(?: a day)?(?:,? (?:and )?7 days a week)?|7 days a week|(?:a)?round the clock|day and night'],
  [/\bno appointments?\b|\bwalk[- ]?ins?\b|\bjust (?:turn|walk|drop|pop) (?:up|in)\b|\bdrop[- ]in\b|\bno (?:need to book|booking)\b|\bn[’']t need to book\b/i, 'walk[- ]ins?(?: (?:are )?(?:always )?welcome)?|no appointments? (?:is |are )?(?:needed|necessary|required)|no need to book|just (?:turn|walk|drop|pop) (?:up|in)'],
  [/\bdeliver/i, 'deliver(?:y|ies|s|ed|ing)?'],
  [/\b(?:public liability|insurance|insured)\b/i, 'insured|insurance'],
  [/\bdbs\b/i, 'dbs[- ]checked|dbs checks?'],
  [/\bguarantee|\bwarrant/i, 'guarantee[sd]?|warrant(?:y|ies)'],
  [/\baward/i, 'award[- ]winning|awards?'],
  [/\bfamily[- ](?:business|firm|run|owned)\b/i, 'family[- ](?:run|owned|business|firm)'],
  [/\bpark(?:ing)?\b[^.!?\n]{0,24}\bfree\b|\bfree\b[^.!?\n]{0,12}\bpark/i, 'free parking|park(?:ing)? (?:is )?(?:for )?free'],
  [/\bparking\b|\bcar park\b|\bpark (?:at|on|in|out|behind|for|your)\b/i, 'parking|car park'],
  [/\bseats?\b|\bseating\b/i, 'seating|seats?'],
  [/\b(?:\d|five|four)[- ]stars?\b/i, '(?:top[- ]|highly[- ])?rated|ratings?'],
  [/\b(?:take[- ]?away|take[- ]?out)\b/i, 'take[- ]?away|take[- ]?out'],
  [/\bexperience\b/i, 'experienced|experience'],
  [/\bwood[- ]fired\b/i, 'wood[- ]fired ovens?'],
  [/\breg\b\.?|\bregistered\b/i, 'registered|registration'],
  [/\b(?:open|stays?(?: open)?|close) late\b|\blate[- ](?:night|opening)\b|\b(?:till|until) late\b/i, 'late[- ]nights?(?: opening)?|late opening|open(?:s|ing)? late|(?:till|until) late|stay(?:s|ing)? open late'],
  [/\b(?:dad|mum|mom|father|mother|parents|grand(?:dad|father|mother|ma|pa)|husband|wife|brothers?|sisters?|sons?|daughters?)\b/i, 'family[- ](?:run|owned|business|firm)'],
  [/\b(?:come|travel|drive|go) (?:out )?to (?:you|your)\b|\bmobile\b/i, 'mobile service|(?:we|i) come to you|home visits?'],
]

interface Facts {
  /** The person said this, as a fact about the business, in any close form. */
  allows: (text: string) => boolean
  /** The person said they do not have or do this ("no parking", "not open on Sundays"). */
  denies: (text: string) => boolean
  /** The word appears anywhere in what the person wrote, in any loose form. */
  mentions: (word: string) => boolean
  /** Numbers the person gave as a count, a size or a year. A price, a house number, a phone number
   *  or a time of day is not in here: it allows nothing but itself. */
  counts: Set<string>
  /** Numbers that only follow from a word ("double" is two). */
  implied: Set<string>
  ordinals: Set<number>
  durations: Set<string>
  /** Hour on a 12-hour clock to the halves of the day the person gave it in ('' when they gave neither). */
  clock: Map<number, Set<string>>
  /** Minutes the person wrote beside an hour ("8.30am", "5:30"). */
  minutes: Set<string>
  percents: Set<string>
  /** Days the business is open or does something, and days the person said it is closed. */
  days: Set<number>
  closed: Set<number>
  /** The person said every day. */
  daily: boolean
  months: Set<number>
  /** Names the person wrote with a capital mid-sentence: places, streets, the business. */
  proper: Set<string>
  /** Street names from the person's address, lower case ("marina road"). */
  streets: string[]
  /** A name the model chose for the business: kept where it stands, never the person's word. */
  names: string[]
  /** Other wordings of what the person said. */
  also: RegExp[]
  raw: string
}

function spanOf(a: number, b: number, size: number): number[] {
  const out = [a]
  for (let i = a; i !== b && out.length <= size; ) { i = (i + 1) % size; out.push(i) }
  return out
}

/** Whether the day at `at` is named as closed: the last opening word before it in its sentence decides. */
function namedClosed(text: string, at: number): boolean {
  const sentence = text.slice(0, at).split(/[.!?;\n]/).pop() ?? ''
  const words = sentence.match(/(?<![A-Za-z])(?:not open|closed|shut|except|excluding|apart from|other than|but|not|open(?:s|ing)?)(?![A-Za-z])/gi)
  return !!words && !/^open/i.test(words[words.length - 1])
}

export function suppliedFacts(given: string): Facts {
  const supplied = plainChars(given)
  const stems = new Set<string>()
  const tokens = wordsOf(supplied)
  tokens.forEach((w, i) => {
    for (const f of forms(w)) stems.add(f)
    // "wi fi", "hand made" and "half day" also allow the joined spelling.
    if (i + 1 < tokens.length) stems.add(spell(w + tokens[i + 1]))
  })
  const mentions = (w: string) => wordsOf(w).every(x => forms(x).some(f => stems.has(f)))
  const spoken = ` ${tokens.join(' ')} `

  // Claim words count only where the person said them about the business: not in an address
  // ("3 Marina Road" is no marina), not about the website they are asking for ("a free website"),
  // and not where they said they lack the thing ("there is no parking").
  const streets: string[] = []
  const street = (m: string) => { streets.push(m.replace(/^\d+[a-z]?,?\s+/i, '').replace(/\.$/, '').toLowerCase()); return ' . ' }
  const about = supplied.replace(new RegExp(STREET_RE.source, 'g'), street).replace(NAMED_STREET, street).replace(ABOUT_THE_SITE, ' ').replace(TO_THE_BUILDER, m => m.replace(/[A-Za-z]+$/, ' '))
  const said = new Set<string>()
  const unsaid = new Set<string>()
  let positive = ''
  const take = (set: Set<string>, text: string) => {
    const ws = wordsOf(text)
    ws.forEach((w, i) => { for (const x of near(w)) set.add(x); if (i + 1 < ws.length) set.add(spell(w + ws[i + 1])) })
  }
  for (const clause of about.split(/[.!?;\n]+(?=\s|$)|,\s+|\s+(?:but|although|though)\s+|\s+and\s+(?=(?:we|i|there|it|they|you|our|my|the)\s)/i)) {
    const no = clause.match(NEGATION)
    positive += `${no ? clause.slice(0, no.index) : clause}. `
    take(said, no ? clause.slice(0, no.index) : clause)
    if (no) take(unsaid, clause.slice(no.index))
  }
  const has = (set: Set<string>, w: string) => near(w).some(x => set.has(x))
  const allows = (text: string) => {
    const all = wordsOf(text)
    const w = all.filter(x => !SMALL.has(x))
    // A phrase made only of small words ("more than just") has to be said as that phrase.
    if (!w.length) return all.length > 0 && (all.length === 1 ? mentions(all[0]) : spoken.includes(` ${all.join(' ')} `))
    return w.every(x => has(said, x)) || has(said, w.join(''))
  }
  const denies = (text: string) => {
    const w = wordsOf(text).filter(x => !SMALL.has(x))
    return w.length > 0 && w.some(x => has(unsaid, x)) && w.every(x => has(unsaid, x) || has(said, x))
  }

  // Numbers, by what each one was. Everything that is not a count is blanked out first.
  const blank = (t: string, re: RegExp) => t.replace(re, m => ' '.repeat(m.length))
  let rest = blank(supplied, new RegExp(EMAIL_RE.source, 'gi'))
  rest = blank(rest, new RegExp(PRICE_RE.source, 'gi'))
  rest = blank(rest, /(?<![A-Za-z0-9.])\d+(?:\.\d+)?p(?![A-Za-z])/g)
  const military = [...rest.matchAll(MILITARY)]
  rest = blank(rest, MILITARY)
  // A phone number never runs past the end of a sentence.
  rest = rest.replace(/\+?\d(?:[\d ()-]|\.(?=\d))*\d/g, m => (m.replace(/\D/g, '').length >= 7 ? ' '.repeat(m.length) : m))
  rest = blank(rest, /(?<![\d-])\d{3}[-.]\d{4}(?![\d-])/g)
  rest = blank(rest, new RegExp(STREET_RE.source, 'g'))
  rest = blank(rest, new RegExp(POSTCODE_RE.source, 'g'))

  const clock = new Map<number, Set<string>>()
  const minutes = new Set<string>()
  const tick = (h: number, half: string, mm?: string) => {
    const h12 = h % 12 || 12
    if (!clock.has(h12)) clock.set(h12, new Set())
    clock.get(h12)!.add(half)
    if (mm && Number(mm) !== 0) minutes.add(mm)
  }
  const tick24 = (h: number, mm?: string) => (h > 12 ? tick(h, 'pm', mm) : h === 0 ? tick(12, 'am', mm) : tick(h, h === 12 ? 'pm' : '', mm))
  for (const m of rest.matchAll(CLOCK)) tick(Number(m[1]), m[3][0].toLowerCase() === 'a' ? 'am' : 'pm', m[2])
  for (const m of rest.matchAll(CLOCK_24)) tick24(Number(m[1]), m[2])
  for (const m of rest.matchAll(OCLOCK)) tick(Number(m[1]), '')
  for (const m of military) { tick24(Number(m[1]), m[2]); tick24(Number(m[3]), m[4]) }
  for (const m of rest.matchAll(CLOCK_WORD)) tick(12, m[1].toLowerCase() === 'midnight' ? 'am' : 'pm')
  // A time written with am or pm is marked, so "5-7pm" still reads as a range.
  let marked = rest.replace(CLOCK, m => `@${' '.repeat(m.length - 1)}`).replace(CLOCK_24, m => `@${' '.repeat(m.length - 1)}`).replace(OCLOCK, m => `@${' '.repeat(m.length - 1)}`)
  rest = marked.replace(/@/g, ' ')
  // A number written without am or pm ("open 9 to 5", "till 8") can be either half of the day.
  const hours = (m: RegExpMatchArray, list: Array<[string | undefined, string | undefined]>) => {
    const at = m.index ?? 0
    // With minutes it can only be a time.
    if (!list.some(([, mm]) => mm) && !TIME_FOLLOWS.test(marked.slice(at + m[0].length))) return false
    const given = list.filter(([h]) => h !== undefined)
    if (given.some(([h]) => Number(h) > 24 || Number(h) === 0)) return false
    // "9-5" in ordinary opening hours is morning to afternoon. Anything else may be either half.
    const [a, b] = given.map(([h]) => Number(h))
    const daytime = given.length === 2 && a >= 6 && a <= 11 && b >= 1 && b <= 8
    given.forEach(([h, mm], i) => { if (Number(h) > 12) tick24(Number(h), mm); else tick(Number(h), daytime ? (i === 0 ? 'am' : 'pm') : '', mm) })
    return true
  }
  const opening = (at: number) => new RegExp(`(?:${DAY_TOKEN}|open(?:s|ing)?|hours|closed?|closes|shuts?|from|until|till|til|at|by|days|daily|lunch|dinner|breakfast|roast|served?|starts?|evenings?|mornings?|holidays?|weekends?|weekdays?)[^A-Za-z0-9]*$`, 'i').test(marked.slice(Math.max(0, at - 40), at))
  for (const m of marked.matchAll(BARE_RANGE)) {
    if (!hours(m, [[m[1], m[2]], [m[3], m[4]]])) continue
    const at = m.index ?? 0
    // Opening hours are not counts. A range with no such word around it may be either ("ages 5-11").
    if (opening(at) || new RegExp(`^\\s*(?:${DAY_TOKEN}|daily|every|each|week)`, 'i').test(marked.slice(at + m[0].length))) { rest = rest.slice(0, at) + ' '.repeat(m[0].length) + rest.slice(at + m[0].length) }
  }
  for (const m of marked.matchAll(LED_HOUR)) {
    const word = m[3] ? String(wordNumber(m[3])) : undefined
    if (!hours(m, [[m[1] ?? word, m[2]]])) continue
    const at = m.index ?? 0
    rest = rest.slice(0, at) + ' '.repeat(m[0].length) + rest.slice(at + m[0].length)
  }
  for (const m of marked.matchAll(PAST_HOUR)) {
    const h = /^\d/.test(m[2]) ? Number(m[2]) : wordNumber(m[2]) ?? 0
    const how = m[1].toLowerCase()
    if (h < 1 || h > 12) continue
    if (/to$/.test(how)) tick(h === 1 ? 12 : h - 1, '', '45')
    else tick(h, '', /quarter/.test(how) ? '15' : '30')
    const at = m.index ?? 0
    rest = rest.slice(0, at) + ' '.repeat(m[0].length) + rest.slice(at + m[0].length)
  }
  // "3.15" on its own, with minutes, is a time too.
  for (const m of rest.matchAll(/(?<![A-Za-z0-9.:$£€])(\d{1,2})[.:]([0-5]\d)(?![\d.:%]|\s?(?:miles?|km|kg|hours?|hrs?|m\b|x\b|percent))/g)) if (Number(m[1]) <= 24) { tick24(Number(m[1]), m[2]); if (Number(m[1]) <= 12) tick(Number(m[1]), '', m[2]) }
  marked = ''

  const percents = new Set<string>()
  for (const m of supplied.matchAll(PERCENT)) { const n = /^\d/.test(m[1]) ? canon(m[1]) : /hundred/i.test(m[1]) ? '100' : String(wordNumber(m[1])); percents.add(n) }
  rest = blank(rest, PERCENT)

  const durations = new Set<string>()
  const lasting = (key: string | null) => { if (key) for (const k of sameLength(key)) durations.add(k) }
  for (const m of rest.matchAll(DURATION)) {
    // "$25 an hour" is a rate. It says nothing about how long anything takes.
    if (/^an?$/i.test(m[2]) && !m[1] && RATE.test(supplied.slice(0, m.index ?? 0))) continue
    for (const q of [m[1], m[2]]) if (q) lasting(durationKey(q, m[4], !!(m[3] || m[5])))
  }
  for (const m of supplied.matchAll(DAY_LENGTH)) lasting(dayLengthKey(m))
  if (/\bfortnight/i.test(supplied)) lasting('2w')
  rest = blank(rest, DURATION)

  const counts = new Set<string>()
  for (const m of rest.matchAll(/(?<![A-Za-z])\d+(?:,\d{3})*(?:\.\d+)?/g)) counts.add(canon(m[0]))
  for (const m of rest.matchAll(new RegExp(`(?<![A-Za-z])(?:${NUMBER_WORD})(?![A-Za-z])`, 'gi'))) { const n = wordNumber(m[0]); if (n !== null) counts.add(String(n)) }
  const ordinals = new Set<number>()
  for (const m of supplied.matchAll(/(?<![A-Za-z0-9])(\d{1,2})(?:st|nd|rd|th)(?![A-Za-z])/gi)) ordinals.add(Number(m[1]))
  for (const w of tokens) { const n = ORDINALS.indexOf(w); if (n > 0) ordinals.add(n) }
  // "third generation butchers" may be written "three generations of butchers".
  for (const n of ordinals) if (n > 1) counts.add(String(n))
  // "Me and my sister" are two.
  if (/\bme and my\b|\bmy [a-z]+ and (?:i|me)\b/i.test(supplied)) counts.add('2')
  const implied = new Set<string>()
  for (const w of tokens) if (w in QUANTITY_WORDS) implied.add(String(QUANTITY_WORDS[w]))

  const days = new Set<number>()
  const closed = new Set<number>()
  let statedOpen = false
  for (const m of supplied.matchAll(new RegExp(`(?<![A-Za-z])(${DAY_TOKEN})(?:${TO}(${DAY_TOKEN}))?(?![A-Za-z])`, 'gi'))) {
    const a = dayIndex(m[1]); const b = m[2] ? dayIndex(m[2]) : -1
    if (a < 0) continue
    // "Sun" and "Sat" on their own, in lower case, are words.
    if (!m[2] && /^(?:sun|sat|wed|mon|fri)$/.test(m[1])) continue
    const shut = namedClosed(supplied, m.index ?? 0)
    if (!shut && (b >= 0 || /(?<![A-Za-z])open(?:s|ing)?[^.!?;\n]*$/i.test(supplied.slice(0, m.index ?? 0)))) statedOpen = true
    for (const d of b >= 0 ? spanOf(a, b, 7) : [a]) (shut ? closed : days).add(d)
  }
  for (const m of supplied.matchAll(TWO_LETTER_DAYS)) { statedOpen = true; for (const d of spanOf(TWO_LETTER.indexOf(m[1].toLowerCase()), TWO_LETTER.indexOf(m[2].toLowerCase()), 7)) days.add(d) }
  const daily = /\b(?:every\s?day|daily|(?:7|seven) days|all week|each day|24\s?\/\s?7)\b/i.test(supplied)
  if (daily) for (let d = 0; d < 7; d++) days.add(d)
  if (/\b(?:week\s?days|working week)\b/i.test(supplied)) { statedOpen = true; for (let d = 1; d < 6; d++) days.add(d) }
  if (/\bweekends?\b/i.test(supplied)) { days.add(6); days.add(0) }
  // "Closed on Sundays" and nothing else about days: the other six are open.
  if (closed.size && !statedOpen) for (let d = 0; d < 7; d++) days.add(d)
  for (const d of closed) days.delete(d)
  if (/\b24\s?\/\s?7\b/.test(supplied)) lasting('1440m')

  const months = new Set<number>()
  // "May" is a month when it has a capital or sits beside another month; "you may call" is not.
  for (const m of supplied.matchAll(new RegExp(`(?<![A-Za-z])(${MONTH_TOKEN})(?:${TO}(${MONTH_TOKEN}))?(?![A-Za-z])`, 'gi'))) {
    const a = monthIndex(m[1]); const b = m[2] ? monthIndex(m[2]) : -1
    if (a < 0 || (m[1] === 'may' && b < 0)) continue
    for (const d of b >= 0 ? spanOf(a, b, 12) : [a]) months.add(d)
  }
  const proper = new Set<string>()
  for (const m of supplied.matchAll(/(?<=[a-z0-9,;:)’'"]\s+|[-/&]\s*)[A-Z][A-Za-z’'-]{2,}/g)) for (const w of wordsOf(m[0])) proper.add(w)

  const also: string[] = SAME_THING.filter(([theirs]) => theirs.test(positive) || (/\\bno /.test(theirs.source) && theirs.test(about))).map(([, ours]) => ours)
  // A year the business started may be written "Est. 1987", "founded in 1987" or "since 1987".
  for (const m of supplied.matchAll(/\b(?:open(?:ed|ing)?|establish(?:ed)?|est|found(?:ed)?|start(?:ed)?|began|begun|since|set up|going|trading|running|born|launched)\b\.?[^.!?\n]{0,40}?\b((?:1[6-9]|20)\d\d)\b/gi)) also.push(`(?:est\\.?|established|founded|opened|started|since|open since|trading since|going since)(?: in| since)?\\s*${m[1]}`)
  // "A plumber for 15 years" may be written "15 years of experience".
  for (const m of supplied.matchAll(new RegExp(`(?<![A-Za-z0-9$£€])(\\d+|${NUMBER_WORD})\\+?\\s+years?(?![A-Za-z])`, 'gi'))) {
    const n = /^\d/.test(m[1]) ? Number(m[1]) : wordNumber(m[1])
    if (n !== null) also.push(`(?:${n}|${m[1].replace(/\s+/g, '\\s+')})\\+?\\s+years?(?:[’']|\\s+of)?(?:\\s+experience)?(?:\\s+in\\s+(?:business|the\\s+trade))?`)
  }
  // "Two classes a week" may be written "twice a week".
  for (const m of about.matchAll(/(?<![A-Za-z0-9])(two|2|three|3|four|4|five|5)\s+(?:[a-z]+\s+){0,2}(?:a|per|each|every)\s+(day|week|month|year)(?![A-Za-z])/gi)) {
    const n = /^\d/.test(m[1]) ? Number(m[1]) : wordNumber(m[1])
    also.push(n === 2 ? `twice (?:a|per|each|every) ${m[2]}` : `(?:${n}|${ONES.split('|')[(n ?? 1) - 1]}) times (?:a|per|each|every) ${m[2]}`)
  }
  return { allows, denies, mentions, counts, implied, ordinals, durations, clock, minutes, percents, days, closed, daily, months, proper, streets, names: [], also: [...new Set(also)].map(src => new RegExp(`(?<![A-Za-z0-9])(?:${src})(?![A-Za-z0-9])`, 'gi')), raw: supplied }
}

// ───────── Finding what was not given ─────────

/** Prices, phone numbers, emails and street addresses: dataIssues owns those checks. */
const GUARDED: RegExp[] = [new RegExp(PRICE_RE.source, 'gi'), new RegExp(PHONE_RE.source, 'g'), new RegExp(EMAIL_RE.source, 'gi'), new RegExp(STREET_RE.source, 'g'), new RegExp(POSTCODE_RE.source, 'g')]
const RANGE_PART = `(?:\\d{1,2}(?:[:.]\\d{2})?\\s?(?:a\\.?m\\.?|p\\.?m\\.?)?|noon|midday|midnight|${HOUR_WORDS}|${DAY_TOKEN}|${MONTH_TOKEN})`
const RANGE_BEFORE = new RegExp(`(?<![A-Za-z0-9])${RANGE_PART}\\s*(?:${JOINS}|-|–|—)\\s*$`, 'i')
const RANGE_AFTER = new RegExp(`^\\s*(?:${JOINS}|-|–|—)\\s*${RANGE_PART}(?![A-Za-z0-9])`, 'i')
/** "and Saturday 9am to 4pm": the day a wrong time was given for goes with the time. */
const DAY_BEFORE = new RegExp(`(?:(?:,|\\band\\b|&|\\bor\\b)\\s*)?(?:\\bon\\s+)?(?<![A-Za-z])(?:${DAY_TOKEN})(?:${TO}(?:${DAY_TOKEN}))?[\\s,:]*(?:(?:from|at)\\s+)?$`, 'i')
const DAY_AFTER = new RegExp(`^\\s+(?:on\\s+|every\\s+|each\\s+)(?:${DAY_TOKEN})(?:${TO}(?:${DAY_TOKEN}))?(?![A-Za-z])`, 'i')
const SHORT_MONTH = /(?<![A-Za-z])(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)(?![A-Za-z])/g
/** Words that turn a number into a limit or a condition, so the whole claim rests on it. */
const LIMIT = /(?<![A-Za-z])(?:minimum|maximum|min|max|limit(?:ed)?|at least|at most|no more than|no fewer than|up to|only|extra|off|per|if|unless|when|before|after)(?![A-Za-z])/i
/** Everyday words that can open a sentence with a capital, or sit in a heading, without being a name. */
const PLAIN = new Set('about above across add after again ahead all also always and answer any anyone anything anytime are around ask at away back be because been before below best better between big bit book both bring browse business but buy by call can card care chat check choose click close come contact cost costs could day days details did do does done down drop each easy email enjoy enquire enquiry even ever every everything explore feel find first follow for from full get give go good got great happy has have hear hello help here hi home hope hour hours how idea if in info information inside into is it its join just keep know last later learn leave let like list little local look love made make many may maybe meet menu message might more most much must my name near need new next nice no not note now of off offer offers often on once one only open opening or order other our out over own page part pay people person phone pick place plan please pop price prices question questions quick quote read ready really reach right ring say see send service services set shop should show simple site so some something soon sorry start stay step steps still stop story sure take talk tell text than thank thanks that the their them then there these they thing things this those through time times to today together too top touch try turn up us use very view visit wait want was way ways we website week welcome well were what when where which while who why will with work works would write yes yet you your'.split(' '))
const plainWord = (w: string) => PLAIN.has(w) || PLAIN.has(w.replace(/(?:es|s|ed|ing)$/, '')) || w.length < 3

function scan(text: string, f: Facts, label = false): { hits: Hit[]; kept: Span[]; hard: Span[]; guarded: Span[] } {
  const taken: Span[] = []
  const kept: Span[] = []
  const guarded: Span[] = []
  const found: Hit[] = []
  const free = (s: number, e: number) => !taken.some(([a, b]) => s < b && e > a)
  const keep = (s: number, e: number) => { taken.push([s, e]); kept.push([s, e]) }
  const flag = (s: number, e: number, mode: Mode, range = false, whole = false) => { taken.push([s, e]); found.push({ start: s, end: e, text: text.slice(s, e), mode, family: 'detail', self: false, range, whole }) }
  const when = (ok: unknown, s: number, e: number) => (ok ? keep(s, e) : flag(s, e, 'claim', true))
  const each = (re: RegExp, fn: (m: RegExpMatchArray, s: number, e: number) => void) => {
    for (const m of text.matchAll(re)) { const s = m.index ?? 0; const e = s + m[0].length; if (free(s, e)) fn(m, s, e) }
  }
  const digits = f.raw.replace(/\D/g, '')
  const clockOk = (h12: number, half: string, minutes: string | undefined) => {
    if (minutes && Number(minutes) !== 0 && !f.minutes.has(minutes)) return false
    const halves = f.clock.get(h12)
    return !!halves && (halves.has(half) || halves.has('') || half === '')
  }
  // "0900-1700" is a pair of times, unless it is the person's own phone number.
  each(MILITARY, (m, s, e) => { if (!digits.includes(m[0].replace(/\D/g, ''))) when([[m[1], m[2]], [m[3], m[4]]].every(([h, mm]) => clockOk(Number(h) % 12 || 12, Number(h) > 12 ? 'pm' : '', mm)), s, e) })
  for (const re of GUARDED) each(re, (_m, s, e) => { keep(s, e); guarded.push([s, e]) })
  // A short phone number ("555-0142") is one thing: the person's own, or not.
  each(/(?<![\d-])\d{3}[-.\s]\d{4}(?![\d-])/g, (m, s, e) => { if (digits.includes(m[0].replace(/\D/g, ''))) { keep(s, e); guarded.push([s, e]) } else flag(s, e, 'claim') })
  // Fractions and odds: "1/2 an hour", "1½ hours", "three quarters of an hour", "nine out of ten".
  each(new RegExp(`(?<![A-Za-z0-9/])(?:\\d+\\s?)?[½¼¾⅓⅔](?:\\s*(?:an?\\s+)?(?:${UNITS})(?![A-Za-z]))?|(?<![\\d/])\\d\\/\\d(?![\\d/])(?:\\s*(?:of\\s+)?(?:an?\\s+)?(?:${UNITS})(?![A-Za-z]))?|(?<![A-Za-z])(?:three[- ]quarters|(?:a|one)\\s+(?:quarter|third)|two[- ]thirds)\\s+of\\s+an?\\s+(?:${UNITS})(?![A-Za-z])|(?<![A-Za-z0-9])(?:\\d+|${NUMBER_WORD})\\s+(?:out\\s+of|in\\s+every)\\s+(?:\\d+|${NUMBER_WORD})(?![A-Za-z0-9])`, 'gi'), (m, s, e) => { if (!f.raw.toLowerCase().includes(m[0].toLowerCase())) flag(s, e, 'claim', false, true) })
  // The person's fact in other everyday words, and the street they gave, are theirs.
  const same: Span[] = []
  for (const re of f.also) for (const m of text.matchAll(re)) {
    const s = m.index ?? 0; const e = s + m[0].length
    // "$25 an hour" does not make "it takes an hour" theirs.
    if (/^(?:an?|per)\s/i.test(m[0]) && (TAKES.test(text.slice(0, s)) || /\b(?:half|quarter of|in|for)\s+$/i.test(text.slice(0, s)))) continue
    same.push([s, e]); if (free(s, e)) keep(s, e)
  }
  const lower = text.toLowerCase()
  for (const name of [...f.streets, ...f.names]) for (let at = lower.indexOf(name); at >= 0; at = lower.indexOf(name, at + 1)) same.push([at, at + name.length])
  each(IDIOMS, (_m, s, e) => { taken.push([s, e]) })
  // The number of a step is not a count of anything.
  each(/^\s*\d{1,2}[.):](?=\s)|(?<![A-Za-z])(?:step|stage|part|phase|option|level)\s+(?:\d{1,2}|one|two|three|four|five|six)(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:\d|two|three|four|five|six)\s+(?:(?:easy|simple|quick|short)\s+)?steps?(?![A-Za-z])/gi, (_m, s, e) => { taken.push([s, e]) })
  each(ALWAYS_OPEN, (m, s, e) => ((/^24/.test(m[0]) ? /\b24\s?(?:\/\s?7|[- ]hours?)\b/i.test(f.raw) : f.daily || f.allows(m[0])) ? keep(s, e) : flag(s, e, 'claim', false, true)))
  each(DAY_LENGTH, (m, s, e) => {
    if (f.durations.has(dayLengthKey(m)) || f.allows(m[0])) keep(s, e)
    else flag(s, e, 'word')
  })
  each(CLOCK, (m, s, e) => { const h = Number(m[1]); const half = m[3][0].toLowerCase() === 'a' ? 'am' : 'pm'; when(clockOk(h % 12 || 12, half, m[2]), s, e) })
  each(CLOCK_24, (m, s, e) => { const h = Number(m[1]); when(clockOk(h % 12 || 12, h > 12 ? 'pm' : h === 0 ? 'am' : '', m[2]), s, e) })
  each(OCLOCK, (m, s, e) => when(clockOk(Number(m[1]) % 12 || 12, '', undefined), s, e))
  each(CLOCK_WORD, (m, s, e) => when(f.allows(m[1]) || f.clock.get(12)?.has(m[1].toLowerCase() === 'midnight' ? 'am' : 'pm') || f.clock.get(12)?.has(''), s, e))
  each(PAST_HOUR, (m, s, e) => {
    const h = /^\d/.test(m[2]) ? Number(m[2]) : wordNumber(m[2]) ?? 0
    const how = m[1].toLowerCase()
    if (how === 'half' && !/^\d/.test(m[2])) return
    when(/to$/.test(how) ? clockOk(h === 1 ? 12 : h - 1, '', '45') : clockOk(h, '', /quarter/.test(how) ? '15' : '30'), s, e)
  })
  // Bare hours: "9 to 5" is a pair of times when the person gave both as times.
  const partOfDay = (after: string) => { const m = after.match(PART_OF_DAY); return m ? (m[1]?.toLowerCase() === 'morning' ? 'am' : 'pm') : '' }
  each(BARE_RANGE, (m, s, e) => {
    if (!m[3] || (!m[2] && !m[4] && !TIME_FOLLOWS.test(text.slice(e))) || Number(m[1]) > 24 || Number(m[3]) > 24) return
    const half = partOfDay(text.slice(e))
    if (clockOk(Number(m[1]) % 12 || 12, Number(m[1]) > 12 ? 'pm' : '', m[2]) && clockOk(Number(m[3]) % 12 || 12, Number(m[3]) > 12 ? 'pm' : half, m[4])) return keep(s, e)
    // "Ages 5-11" is a pair of counts when the person gave them as counts.
    if (!m[2] && !m[4] && f.counts.has(canon(m[1])) && f.counts.has(canon(m[3]))) return keep(s, e)
    flag(s, e, 'claim', true)
  })
  each(LED_HOUR, (m, s, e) => {
    const h = m[1] ? Number(m[1]) : m[3] ? wordNumber(m[3]) ?? 0 : 0
    if (!h || h > 24 || !TIME_FOLLOWS.test(text.slice(e))) return
    const at = e - (m[1] ?? m[3] ?? '').length - (m[2] ? m[2].length + 1 : 0)
    let half = h > 12 ? 'pm' : partOfDay(text.slice(e))
    // "Open till 9" with no opening time beside it is an evening: a 9am start does not cover it.
    const closing = /^(?:until|till|[’']?til|closes?|shuts?)/i.test(m[0]) && !/(?:\d|@|[ap]\.?m\.?)\s*$/i.test(text.slice(0, s))
    if (!half && closing && h < 12 && f.clock.get(h) && !f.clock.get(h)!.has('') && !f.clock.get(h)!.has('pm')) half = 'pm'
    const ok = clockOk(h % 12 || 12, half, m[2])
    if (ok) return keep(at, e)
    // A count the person gave may follow these words too ("from 5 people" never gets here).
    if (!half && !m[2] && f.counts.has(String(h))) return keep(at, e)
    flag(at, e + (text.slice(e).match(PART_OF_DAY)?.[0].length ?? 0), 'claim', true)
  })
  each(PERCENT, (m, s, e) => {
    const n = /^\d/.test(m[1]) ? canon(m[1]) : /hundred/i.test(m[1]) ? '100' : String(wordNumber(m[1]))
    if (f.percents.has(n)) keep(s, e)
    else flag(s, e, 'claim', false, true)
  })
  each(DURATION, (m, s, e) => {
    const loose = /^an?$/i.test(m[2]) && !m[1]
    // "$25 an hour" is a rate, and "a day on the water" is no measure.
    if (loose && !TAKES.test(text.slice(0, s))) return
    const keys = [m[1], m[2]].filter(Boolean).map(q => durationKey(q, m[4], !!(m[3] || m[5])))
    if (keys.every(k => k !== null && f.durations.has(k))) return keep(s, e)
    // "Train for a day", "in a week": no figure in it, and the person named that very thing ("day pass").
    if (loose && f.mentions(m[4]) && !/(?:takes?|lasts?|allow|within|under|over|about|around|nearly|almost|every|after)\s+$/i.test(text.slice(0, s))) return
    const hyphened = /^[^\s]+-[A-Za-z]+$/.test(m[0]) || (!/s$/i.test(m[4]) && !loose)
    flag(s, e, hyphened ? 'word' : 'claim')
  })
  // A day in a sentence that says "closed" is right when it is a day they are closed.
  const days = (re: RegExp) => each(re, (m, s, e) => {
    const d = dayIndex(m[0])
    const shut = namedClosed(text, s)
    when(shut ? f.closed.has(d) || (f.days.size > 0 && !f.days.has(d)) : f.days.has(d), s, e)
  })
  days(new RegExp(`(?<![A-Za-z])(?:${DAY_NAMES.join('|')})s?(?![A-Za-z])`, 'gi'))
  // Short day names only count beside another day, a time or an opening word ("Tue - Sat", "Sat 9am", "Open on Sun"); "Sun" alone is the sun.
  const SHORT_DAY = /(?<![A-Za-z])(?:Mon|Tues?|Weds?|Thu(?:rs?)?|Fri|Sat|Sun)(?![A-Za-z])/g
  if ((text.match(SHORT_DAY) ?? []).length >= 2 || /\b(?:Mon|Tues?|Weds?|Thu(?:rs?)?|Fri|Sat|Sun)\b\.?\s*\d/.test(text)) days(SHORT_DAY)
  else days(/(?<=(?<![A-Za-z])(?:on|open|opens|closed|every|each|until|till)\s+)(?:Mon|Tues?|Weds?|Thu(?:rs?)?|Fri|Sat|Sun)(?![A-Za-z])/g)
  // "Mo-Fr": two-letter days count only as a range.
  each(TWO_LETTER_DAYS, (m, s, e) => when(spanOf(TWO_LETTER.indexOf(m[1].toLowerCase()), TWO_LETTER.indexOf(m[2].toLowerCase()), 7).every(d => f.days.has(d)), s, e))
  each(/(?<![A-Za-z])week(end|day)s?(?![A-Za-z])/gi, (m, s, e) => {
    const want = m[1].toLowerCase() === 'end' ? [6, 0] : [1, 2, 3, 4, 5]
    when(f.allows(m[0]) || want.every(d => f.days.has(d)), s, e)
  })
  each(/(?<![A-Za-z])(?:January|February|March|April|June|July|August|September|October|November|December)(?![A-Za-z])/g, (m, s, e) => when(f.months.has(monthIndex(m[0])), s, e))
  each(new RegExp(`(?<![A-Za-z])May(?=${TO}(?:${MONTH_TOKEN})\\b|\\s+\\d)|(?<=\\b(?:in|from|since|until|till|to|through|of|every|each|during|late|early|mid)\\s+|[-–—]\\s*)May(?![A-Za-z])`, 'g'), (_m, s, e) => when(f.months.has(4), s, e))
  each(SHORT_MONTH, (m, s, e) => when(f.months.has(monthIndex(m[0])) || f.mentions(m[0]), s, e))
  // A count the person never gave. Before a plain noun the number alone goes ("12 roses" reads
  // "roses"); with a measure, after a preposition or as a year it takes its phrase with it.
  const count = (s: number, e: number, attached: boolean) => {
    // A limit or a condition rests on its number: "kids under 12", "two-night minimum".
    const clause = text.slice(Math.max(0, text.lastIndexOf(',', s) + 1), text.indexOf(',', e) < 0 ? text.length : text.indexOf(',', e))
    const whole = LIMIT.test(clause.replace(text.slice(s, e), ' ')) || /(?:\b(?:have|has|having|employs?|sleeps?|seats?|holds?|fits?|under|aged?|ages|minimum(?: of)?|maximum(?: of)?)\s+(?:(?:over|more than|up to|around|about|nearly|almost|room for)\s+)?)$/i.test(text.slice(0, s))
    // "5-star", "12-inch", "3-course": the whole compound goes as one describing word.
    const compound = text.slice(e).match(/^(?:-[A-Za-z]+)+/)
    // "A 15-mile radius" rests on its number; "a 12-inch pizza" is still a pizza.
    if (compound) return flag(s, e + compound[0].length, /^-(?:miles?|km|minutes?|mins?|hours?|days?|years?|months?|weeks?)\b/i.test(compound[0]) ? 'claim' : 'word', false, whole)
    // "Ages five to twelve": a range with one end the person never gave goes as one.
    const num = `(?:\\d+(?:[.,]\\d+)?|${NUMBER_WORD})`
    const lo = text.slice(0, s).match(new RegExp(`(?<![A-Za-z0-9])${num}\\s*(?:to|-|–|—|or)\\s*$`, 'i'))
    const hi = text.slice(e).match(new RegExp(`^\\s*(?:to|-|–|—|or)\\s*${num}(?![A-Za-z0-9])`, 'i'))
    if (lo || hi) return flag(s - (lo?.[0].length ?? 0), e + (hi?.[0].length ?? 0), 'claim', false, true)
    if (attached) return flag(s, e, 'word', false, whole)
    const measure = text.slice(e).match(MEASURE)
    if (measure) return flag(s, e + measure[0].length, 'claim', false, whole)
    const year = /^(?:1[89]|20)\d\d$/.test(text.slice(s, e))
    flag(s, e, year || whole || /(?:\b(?:by|of|within|in|for|to|at|on|seats?|sleeps?|holds?|fits?|from|than|until|under|aged?|ages)\s+)$/i.test(text.slice(0, s)) ? 'claim' : 'word', false, whole)
  }
  /** A number that only follows from a word ("double") is theirs where it says the same thing. */
  const follows = (n: string, s: number, e: number) => f.implied.has(n) && (/(?:\bfor|\bseats?|\bsleeps?|\bfits?|\bholds?|\bcarr(?:y|ies))\s+$/i.test(text.slice(0, s)) || /^[- ](?:person|people|seater|seats?|man|adults?|paddlers?|riders?|guests?|berth|bed)(?![A-Za-z])/i.test(text.slice(e)))
  each(NUMBER, (m, s, e) => {
    const digits = m[0].replace(/[A-Za-z%°+]+$/, '')
    const n = canon(digits)
    const ordinal = /^(?:st|nd|rd|th)$/i.test(m[0].slice(digits.length))
    if (ordinal ? f.ordinals.has(Number(n)) || f.counts.has(n) : f.counts.has(n) || follows(n, s, e)) return keep(s, e)
    // A long number the person wrote out (a charity or company number) is theirs as written.
    if (digits.replace(/\D/g, '').length >= 5 && f.raw.includes(digits)) return keep(s, e)
    count(s, e, /[A-Za-z]$/.test(m[0]))
  })
  each(COUNT_WORD, (m, s, e) => {
    const n = wordNumber(m[0])
    if (n !== null && (f.counts.has(String(n)) || follows(String(n), s, e))) return keep(s, e)
    count(s, e, false)
  })
  // Letters of a trade body or scheme the person never named ("NICEIC approved", "PADI certified").
  if (text !== text.toUpperCase()) each(/(?<![A-Za-z0-9&-])[A-Z]{3,8}(?![A-Za-z0-9&-])/g, (m, s, e) => { if (!COMMON_CAPS.test(m[0]) && !f.mentions(m[0])) flag(s, e, /^\s+(?:rated|approved|registered|certified|accredited|members?|qualified|checked|trained|assured|listed|licensed|insured)\b/i.test(text.slice(e)) ? 'claim' : 'word') })
  // A name the person never gave: a place, a person, a brand ("We also cover Wrexham", "Run by
  // Tom and Jess", "Bosch parts"). Only mid-sentence, where a capital can mean nothing else.
  const capitals = (text.match(/(?<![A-Za-z’'-])[A-Z][a-z]/g) ?? []).length
  const wordCount = (text.match(/[A-Za-z’'-]{2,}/g) ?? []).length
  if (!(label && capitals * 2 > wordCount) && capitals * 2 <= wordCount + 1) {
    each(/(?<=[A-Za-z0-9,;’')]\s+|&\s*)[A-Z][A-Za-z’'-]+/g, (m, s, e) => {
      const w = wordsOf(m[0])
      if (!w.length || m[0] === m[0].toUpperCase() || same.some(([a, b]) => s >= a && e <= b) || w.every(x => plainWord(x) || f.mentions(x) || DAY_NAMES.includes(x.replace(/s$/, '')) || MONTH_NAMES.includes(x))) return
      // "Dan and Mikey keep the shop": the name joined to it at the start of the sentence goes too.
      const pair = text.slice(0, s).match(/^([A-Z][a-z’'-]+)\s+(?:and|&)\s+$/)
      const first = pair && !plainWord(pair[1].toLowerCase()) && !f.mentions(pair[1]) && free(0, s) ? 0 : s
      flag(first, e, 'claim', false, first === 0)
    })
  }
  // An opening time, day or month that is wrong takes the whole range with it ("9am to 9pm"),
  // and the day it was given for ("and Saturday 9am to 4pm").
  for (const h of found) {
    if (!h.range) continue
    const timed = /\d|noon|midday|midnight/i.test(h.text)
    const before = text.slice(0, h.start).match(RANGE_BEFORE)
    if (before) h.start -= before[0].length
    const after = text.slice(h.end).match(RANGE_AFTER)
    if (after) h.end += after[0].length
    const day = timed ? text.slice(0, h.start).match(DAY_BEFORE) : null
    if (day && day[0].trim()) h.start -= day[0].length
    const on = timed && !(day && day[0].trim()) ? text.slice(h.end).match(DAY_AFTER) : null
    if (on) h.end += on[0].length
    h.text = text.slice(h.start, h.end).trim()
  }
  const negated = (s: number) => NEGATION.test(text.slice(Math.max(text.lastIndexOf('.', s - 1), text.lastIndexOf(',', s - 1), text.lastIndexOf(';', s - 1)) + 1, s))
  for (const r of RULES) {
    for (const m of text.matchAll(r.re)) {
      const s = m.index ?? 0
      const e = s + m[0].length
      if (guarded.some(([a, b]) => s < b && e > a)) continue
      // What is left of the phrase once the person's own wording is taken out of it.
      let rest = ''
      for (let i = s; i < e; i++) rest += same.some(([a, b]) => i >= a && i < b) ? ' ' : text[i]
      if (rest !== m[0] && !wordsOf(rest).some(w => !SMALL.has(w))) continue
      // "Every day" and "daily" are the person's own when they said all seven days.
      if (f.daily && /^(?:daily|(?:every|each) (?:single )?day)$/i.test(m[0])) continue
      // "On the hour" is not allowed by "$25 an hour".
      const loose = r.whole && /\bhour\b/i.test(m[0]) && !f.raw.toLowerCase().includes(m[0].toLowerCase())
      if (!loose && f.allows(rest)) continue
      // "No parking" is theirs when they said there is none.
      if (f.denies(rest) && (NEGATION.test(m[0]) || negated(s))) continue
      found.push({ start: s, end: e, text: m[0], mode: r.mode, family: r.family, self: r.self, whole: r.whole })
    }
  }
  // Names the person wrote are kept out of a cut when the sentence still reads without them.
  const hard = [...kept]
  for (const m of text.matchAll(/[A-Z][A-Za-z’'-]{2,}/g)) {
    const w = wordsOf(m[0])
    if (w.length && w.every(x => f.proper.has(x))) kept.push([m.index ?? 0, (m.index ?? 0) + m[0].length])
  }
  // Longest first at each place; a hit inside another is the same slip.
  found.sort((a, b) => a.start - b.start || b.end - a.end || (a.mode === 'claim' ? 1 : 0) - (b.mode === 'claim' ? 1 : 0))
  const hits: Hit[] = []
  for (const h of found) {
    const last = hits[hits.length - 1]
    if (last && h.start < last.end) {
      if (h.whole) last.whole = true
      if (h.end <= last.end) continue
      last.end = h.end
      last.text = text.slice(last.start, last.end)
      if (h.mode === 'claim') last.mode = 'claim'
      continue
    }
    // "friendly and welcoming staff": two describing words in a row are dropped as one.
    if (last && last.mode === 'word' && h.mode === 'word' && /^\s*(?:,|and|&|or|,\s*and)?\s*(?:(?:very|fully|highly|truly|really)\s+)?$/i.test(text.slice(last.end, h.start))) {
      last.end = h.end
      last.text = text.slice(last.start, last.end)
      if (h.whole) last.whole = true
      continue
    }
    // "Tom and Jess", "Wrexham and Warrington": names given together go together.
    if (last && last.mode === 'claim' && h.mode === 'claim' && /^[A-Z]/.test(last.text) && /^[A-Z]/.test(h.text) && /^\s*(?:,|and|&|or)?\s*$/i.test(text.slice(last.end, h.start))) {
      last.end = h.end
      last.text = text.slice(last.start, last.end)
      continue
    }
    hits.push({ ...h })
  }
  for (const h of hits) if (h.mode === 'claim' && OPENS_PHRASE.test(h.text)) h.self = true
  const clear = (spans: Span[]) => spans.filter(([a, b]) => !hits.some(h => a < h.end && b > h.start))
  return { hits, kept: clear(kept), hard: clear(hard), guarded: clear(guarded) }
}

/** Text over this size is refused by the parser, so it is never worth scanning. */
const TOO_LONG = LIMITS.maxBody * 2

// ───────── Mending one sentence ─────────

const FUNCTION_WORDS = new Set('a an the and or but of to for with in on at by from our your their its is are be as than that which who where while very most more every all any both we you they it us i me my this these those there here so if then not no do does can will just also too up out off own am was were been have has had'.split(' '))
const NOT_A_NOUN = new Set('and or but to for with in on at of by from as than that when while so yet is are was were be who which where we you they it if because until since then too also enough a an the'.split(' '))
const DANGLING = /(?:^|[\s,;:–—-]+)(?:a|an|the|our|your|their|its|and|or|but|&|with|at|in|on|of|to|for|from|by|as|is|are|made|using|featuring|including|offering|plus|very|every|all|than|that|while|where|near|over|about|around|just|only|until|till|open|through|per|under|than|if|when|unless|plus)$/i
/** A verb left at the end of a cut with nothing to act on ("an oil change takes"). */
const VERB_END = /(?:^|\s+)(?:(?:was|were|is|are|been)\s+(?:opened|founded|started|established|owned|run|led|built|trained|rated|voted|named)|takes?|lasts?|costs?|runs?|includes?|offers?|features?|provides?|comes?|has|have|uses?|is|are|was|were|seats?|holds?|serves?|boasts?|gets?|needs?|knows?|brings?|adds?)$/i
const CUT_WORD = /(?<![A-Za-z’'-])(?:with|without|featuring|including|using|offering|plus|from|at|in|on|by|beside|behind|inside|outside|along|across|through|around|towards?|to|for|of|and|or|but|while|where|which|that|who|so|then|as|after|before|during|until|till|since|about|over|under|within|thanks to|backed by|[A-Za-z]{3,}ing)(?![A-Za-z’'-])/gi
/** Words ending in -ing that name a thing, so they do not open a phrase. */
const ING_NOUN = /^(?:morning|evening|wedding|building|clothing|opening|something|anything|everything|nothing|thing|king|ring|spring|string|bring|sing|wing|ceiling|pricing|booking|parking|seating|decking|training|styling|baking|cooking|cleaning|plumbing|painting|gardening|catering|tutoring|coaching|grooming|hemming|truing|servicing|cycling|barbering|landscaping|bookkeeping|framing|tailoring|bouldering|climbing|kayaking|paddling|swimming|dining|living|being)$/i
/** The start of a noun phrase: "a", "our", "every" and up to three describing words. */
const NOUN_PHRASE = /(?<![A-Za-z’'-])(?:a|an|the|our|your|their|its|this|that|these|those|every|each|all|some|any|no)(?:\s+[A-Za-z’'-]+){0,3}\s+$/i
/** A slip that starts with one of these is a phrase of its own ("since 1998", "for all ages"). */
const OPENS_PHRASE = /^(?:with|without|from|at|in|on|by|for|since|over|under|within|of|after|before|during|until|till|near|next|around|round|across|opposite|close|just|right|only)(?![A-Za-z])/i
const JOINER = /(?<![A-Za-z’'-])(?:and|or|but|then|while|so)(?![A-Za-z’'-])/i
const LEADING_JOINER = /^\s*(?:and|or|but|plus|&)\s+/i
const BAD_START = /^(?:and|or|but|so|then|where|which|that|who|whose|while|with|without|plus|as well as|than|making|giving|ensuring|perfect|ideal|great|to|of|for|on|at|in|by|from|across|near|around|throughout|over|under|about|after|before|during|until|since|within|into|onto|along|highly|fully|also)\b/i
/** "On Bridge Street" and "In Leeds" can stand on their own. */
const PLACE_START = /^(?:on|at|in|near)\s+(?:\d+\s+)?[A-Z]/
const ADJECTIVE_END = /(?:ed|ful|ous|ive|ic|able|ible|ish|less|est|ly|y|ing|al|ant|ent)$/i

function tidy(t: string): string {
  return t.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').replace(/^[\s,;:&–—-]+/, '').replace(/[\s,;:&–—-]+$/, '').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim()
}

function contentWords(t: string): number {
  const w = t.toLowerCase().match(/[a-z0-9$£€]+(?:[’'][a-z]+)?/g) ?? []
  return w.filter(x => !FUNCTION_WORDS.has(x.replace(/[’'].*$/, '')) && (x.length >= 2 || /\d/.test(x))).length
}

function sound(t: string, label: boolean, newStart: boolean): boolean {
  if (contentWords(t) < (label ? 1 : 2)) return false
  if (DANGLING.test(t) || (!label && VERB_END.test(t))) return false
  return !(newStart && BAD_START.test(t) && !PLACE_START.test(t))
}

/** The whole hyphenated word around a match ("classic-style"), with a strengthening word before it. */
function wholeWord(core: string, h: Hit): Span {
  let s = h.start
  let e = h.end
  const tail = core.slice(e).match(/^(?:-[A-Za-z0-9]+)+/)
  if (tail) e += tail[0].length
  const head = core.slice(0, s).match(/(?:[A-Za-z0-9]+-)+$/)
  if (head) s -= head[0].length
  // "over 2,000 dogs", "a truly classic cut": the word that leans on the slip goes with it.
  const lean = /^(?:\d|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|a (?:hundred|thousand|dozen)|dozen)/i.test(h.text) ? 'over|more than|up to|nearly|almost|around|about|at least|some|just|only' : 'very|truly|really|most|highly|fully|extra|super|absolutely|quite|totally|so|such|simply|always'
  const strong = core.slice(0, s).match(new RegExp(`(?:\\b(?:${lean})\\s+)+$`, 'i'))
  if (strong) s -= strong[0].length
  return [s, e]
}

/** True when the word describes the noun after it, so the word alone can go ("a red kayak"). */
function describes(core: string, h: Hit): boolean {
  if (h.mode === 'adverb') return true
  if (h.mode !== 'word') return false
  const [s, e] = wholeWord(core, h)
  const next = core.slice(e).match(/^ ([A-Za-z][A-Za-z’'-]*)/)
  if (!next || NOT_A_NOUN.has(next[1].toLowerCase())) return false
  // "skilled and welcoming barbers": dropping only the second word would leave "skilled and barbers".
  const before = core.slice(0, s).match(/([A-Za-z’'-]+)\s*(?:,|\band|&)\s*$/i)
  return !(before && ADJECTIVE_END.test(before[1]))
}

function dropWord(core: string, h: Hit): string {
  const [s, e] = wholeWord(core, h)
  let before = core.slice(0, s)
  let after = core.slice(e).replace(/^\s+/, '')
  const vowel = /^[aeiou]/i.test(after) ? !/^(?:uni|use|usu|one\b|eu)/i.test(after) : /^(?:hour|honest|heir)/i.test(after)
  before = before.replace(/\b(a|an)(\s+)$/i, (_m, art: string, gap: string) => (art[0] === 'A' ? 'A' : 'a') + (vowel ? 'n' : '') + gap)
  if (after && /^[A-Z]/.test(core.slice(s)) && (!before.trim() || /[.!?:]\s*$/.test(before))) after = after[0].toUpperCase() + after.slice(1)
  return before + after
}

/**
 * Cuts the phrase that carries a slip. The cut starts at the word that opens the phrase ("with a
 * hot towel", "on our terrace"), or at the start of its noun phrase, and runs to the end of the
 * clause. It never crosses anything in `kept`: it stops at the first joining word before the next
 * kept fact. `tight` stops at the next "and" instead. '' means this cut cannot be made cleanly.
 */
function cutPhrase(core: string, hit: Hit, kept: Span[], tight: boolean, label: boolean, clause: Span[] | null = null): { text: string; newStart: boolean; all?: boolean } {
  const none = { text: '', newStart: false }
  // "Up to 10 cars": the words that lean on a number go with it.
  const h = /^(?:\d|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|a (?:hundred|thousand|dozen)|dozen)/i.test(hit.text) ? { ...hit, start: wholeWord(core, hit)[0] } : hit
  let cs = 0
  let ce = core.length
  let sepBefore: Span | null = null
  let sepAfter: Span | null = null
  for (const m of core.matchAll(/[,;:]\s+|\s+[–—-]\s+/g)) {
    const a = m.index ?? 0
    const b = a + m[0].length
    if (kept.some(([x, y]) => a >= x && b <= y)) continue
    if (b <= h.start) { cs = b; sepBefore = [a, b] } else if (a >= h.end && !sepAfter) { ce = a; sepAfter = [a, b] }
  }
  if (clause) {
    // The clause exists to make this claim, so it goes whole, with the day or time it was made
    // for ("open late on Thursdays"). It stays for a normal cut when it also holds a name, a
    // price, a phone number or an address of the person's, or a fact of theirs before the claim.
    if (kept.some(k => k[0] < ce && k[1] > cs && (k[1] <= h.start || !clause.some(c => c[0] === k[0] && c[1] === k[1])))) return none
    const head = core.slice(0, sepBefore ? sepBefore[0] : 0)
    const rest = sepAfter ? core.slice(sepBefore ? sepAfter[0] : sepAfter[1]) : ''
    const text = (head + rest).replace(sepBefore ? /^$/ : LEADING_JOINER, '')
    return { text, newStart: !sepBefore, all: !tidy(text) }
  }
  const left = Math.max(cs, ...kept.filter(k => k[1] <= h.start).map(k => k[1]))
  const right = Math.min(ce, ...kept.filter(k => k[0] >= h.end).map(k => k[0]))
  let start = h.start
  let opener = ''
  let governed = false
  if (!h.self) {
    for (const m of core.slice(left, h.start).matchAll(CUT_WORD)) {
      const at = left + (m.index ?? 0)
      const previous = core.slice(left, at).match(/([A-Za-z’']+)\s+$/)?.[1].toLowerCase()
      const noun = /ing$/i.test(m[0]) && (ING_NOUN.test(m[0]) || (previous !== undefined && /^(?:a|an|the|our|your|their|its|this|that|and|or|of|for|with)$/.test(previous)))
      if (!noun) { start = at; opener = m[0].toLowerCase() }
    }
    if (!opener) {
      const phrase = core.slice(left, h.start).match(NOUN_PHRASE)
      if (phrase && !phrase[0].trim().split(/\s+/).some(w => VERB_END.test(w))) { start = h.start - phrase[0].length; governed = start > left }
    }
  }
  // "friendly staff", "diagnostic equipment": a describing word goes with the thing it described.
  if (!opener && !h.self && start === h.start) {
    for (let n = 0; n < 2; n++) {
      const word = core.slice(left, start).match(/(?<![A-Za-z’'-])([a-z][a-z’'-]+)\s+$/)
      if (!word || FUNCTION_WORDS.has(word[1]) || VERB_END.test(word[1]) || !ADJECTIVE_END.test(word[1])) break
      start -= word[0].length
    }
  }
  // "highly recommended": the strengthening word goes with the slip.
  const strong = core.slice(left, start).match(/(?:\b(?:very|truly|really|most|highly|fully|widely|well|always|proudly)\s+)+$/i)
  if (strong) start -= strong[0].length
  let end = ce
  if (right < ce) {
    end = right
    const next = core.slice(h.end, right).search(new RegExp(CUT_WORD.source, 'i'))
    if (next >= 0) end = h.end + next
    // "within 10 miles of Derby": what follows belongs to the phrase being cut.
    if (/^\s*of\b/i.test(core.slice(end))) return none
  }
  if (tight) {
    const j = core.slice(h.end, end).match(JOINER)
    if (!j) return none
    end = h.end + (j.index ?? 0)
  }
  while (start > left && /\s/.test(core[start - 1])) start--
  // "finished with a hot towel" minus its phrase leaves only "finished": the clause goes whole.
  // The same for an opening clause, when the rest of the sentence can stand without it.
  const thin = !tight && end >= ce && start > cs && contentWords(core.slice(cs, start)) < (label ? 1 : 2) && !kept.some(k => k[0] >= cs && k[1] <= start)
  if (thin && (cs > 0 || (sepAfter !== null && contentWords(core.slice(sepAfter[1])) >= 2))) start = cs
  if (start <= cs && end >= ce) {
    // The whole clause: it goes with one of the marks around it.
    const head = core.slice(0, sepBefore ? sepBefore[0] : 0)
    const rest = sepAfter ? core.slice(sepBefore ? sepAfter[0] : sepAfter[1]) : ''
    let text = head + rest
    // "cuts, hot towel shaves, and beard trims" minus its middle item reads "cuts and beard trims".
    if (sepBefore && sepAfter && !head.includes(',') && /^,\s+(?:and|or)\b/.test(rest) && !rest.slice(1).includes(',')) text = head + rest.slice(1)
    // "cuts, shaves, and hot towels" minus its last item reads "cuts and shaves".
    const joiner = core.slice(cs, ce).match(/^(and|or)\b/i)
    if (!sepAfter && joiner && head.includes(', ')) text = head.replace(/,\s+(?=[^,]*$)/, ` ${joiner[1].toLowerCase()} `)
    return { text, newStart: !sepBefore }
  }
  let head = core.slice(0, start)
  let rest = core.slice(end)
  const held = () => kept.some(k => k[1] >= head.trimEnd().length && k[0] < head.length)
  let stripped = false
  for (let n = 0; n < 6 && !held(); n++) {
    if (DANGLING.test(head)) head = head.replace(DANGLING, '')
    else if (VERB_END.test(head) && !label) { head = head.replace(VERB_END, ''); stripped = true } else break
  }
  // "has a private dock": the word that governed the cut phrase goes with it.
  if (governed && !stripped && !held() && head.trim()) { head = head.replace(/\s*[A-Za-z’'-]+\s*$/, ''); stripped = true }
  // A sentence that lost its verb and everything after it is only a name.
  if (stripped && !rest.trim() && !label) return none
  if (stripped || !head.trim()) rest = rest.replace(LEADING_JOINER, ' ')
  // "Tuesdays, Thursdays and Saturdays" minus its last day reads "Tuesdays and Thursdays".
  if ((opener === 'and' || opener === 'or') && !stripped) {
    const comma = head.lastIndexOf(', ')
    const last = comma >= 0 ? head.slice(comma + 2).trim() : ''
    if (last && last.split(/\s+/).length <= 2 && !/^(?:we|you|our|your|i|they|it|and|or)\b/i.test(last) && !kept.some(k => k[0] <= comma && k[1] > comma)) head = `${head.slice(0, comma)} ${opener} ${last}`
  }
  return { text: `${head} ${rest}`, newStart: !head.trim() }
}

export interface Mended { text: string; removed: Array<{ text: string; family: Family }> }

/** One sentence or label with everything the person did not give taken out. '' when nothing
 *  honest is left. */
export function mendSentence(sentence: string, f: Facts, label = false): Mended {
  const stop = label ? '' : sentence.match(/[.!?]+["”’)]*\s*$/)?.[0].trim() ?? ''
  const original = label ? sentence.trim() : sentence.trim().slice(0, sentence.trim().length - stop.length)
  const removed: Mended['removed'] = []
  // Longer than any field the parser accepts: not worth the scan.
  if (sentence.length > TOO_LONG) return { text: sentence.trim(), removed }
  let core = plainChars(original)
  let newStart = false
  let cuts = 0
  let drops = 0
  for (let turn = 0; turn < 24; turn++) {
    const { hits, kept, hard, guarded } = scan(core, f)
    if (!hits.length) break
    const claim = hits.find(h => h.whole)
    if (claim) {
      // A claim that opens the sentence is what the sentence is about: only a price, phone number or address holds it back.
      const cut = cutPhrase(core, claim, claim.start === 0 ? guarded : [...kept, ...guarded], false, label, hard.filter(k => !guarded.some(g => g[0] === k[0] && g[1] === k[1])))
      const text = tidy(cut.text)
      if (cut.all || text) {
        removed.push({ text: claim.text, family: claim.family })
        cuts++
        newStart = newStart || cut.newStart
        core = text
        if (!core) break
        continue
      }
    }
    const word = [...hits].reverse().find(h => !(h.whole && h.mode !== 'adverb') && describes(core, h))
    if (word) {
      drops++
      removed.push({ text: word.text, family: word.family })
      core = tidy(dropWord(core, word))
      continue
    }
    const h = hits[0]
    removed.push({ text: h.text, family: h.family })
    cuts++
    // Gentlest cut that still reads: around every fact and name, then around hard facts only
    // (prices, numbers, times, addresses), then only up to the next "and".
    let chosen: { text: string; newStart: boolean } | null = null
    for (const [spans, tight] of [[kept, false], [hard, false], [kept, true]] as Array<[Span[], boolean]>) {
      const cut = cutPhrase(core, h, spans, tight, label)
      const text = tidy(cut.text)
      if (!text) continue
      // A cut that leaves another slip is judged after that one is cut too.
      const more = scan(text, f).hits
      if (tight && more.some(x => x.text === h.text)) continue
      if (!more.length && !sound(text, label, newStart || cut.newStart)) continue
      chosen = { text, newStart: cut.newStart }
      break
    }
    // Nothing reads cleanly: keep what holds a price, phone number or address, drop the rest.
    if (!chosen) {
      const cut = cutPhrase(core, h, hard, false, label)
      chosen = { text: tidy(cut.text), newStart: cut.newStart }
    }
    newStart = newStart || chosen.newStart
    core = chosen.text
    if (!core) break
  }
  if (!removed.length) return { text: sentence.trim(), removed }
  const once = removed.filter((r, i) => removed.findIndex(x => x.text.toLowerCase() === r.text.toLowerCase()) === i)
  // In the order they stood in the sentence, so the note reads the way the page did.
  const at = (r: { text: string }) => { const i = original.toLowerCase().indexOf(r.text.toLowerCase()); return i < 0 ? original.length : i }
  removed.length = 0
  removed.push(...once.sort((a, b) => at(a) - at(b)))
  // Whatever is left has to read as a sentence. A fragment stays only when it carries one of the
  // person's prices, phone numbers, emails or street addresses.
  const remaining = scan(core, f)
  for (const h of remaining.hits) removed.push({ text: h.text, family: h.family })
  if (remaining.hits.length) core = ''
  if (core && cuts && !sound(core, label, newStart) && !remaining.guarded.length) core = ''
  if (core && !cuts && contentWords(core) < 1) core = ''
  // A sentence that now stops on a bare number ("Rated 4.9") or a lone word says nothing true.
  const ends = (t: string) => /(?:\d|%)$/.test(t)
  if (core && (cuts || drops) && ends(core) && !ends(original) && !remaining.hard.some(k => k[1] >= core.length)) core = ''
  if (core && drops && !label && contentWords(core) < 2 && !remaining.guarded.length) core = ''
  // What is left of a mended sentence has to say something of the person's: "Jobs done." and
  // "Options available." are what an invented claim leaves behind.
  if (core && !label && removed.some(r => r.family === 'detail') && !remaining.hard.length && !(core.toLowerCase().match(/[a-z][a-z’'-]+/g) ?? []).some(w => !FUNCTION_WORDS.has(w) && !plainWord(w) && f.mentions(w))) core = ''
  // The business's name on its own says nothing.
  if (core && cuts && !remaining.guarded.length && !PLACE_START.test(core) && (core.match(/[A-Za-z’'-]+/g) ?? []).every(w => FUNCTION_WORDS.has(w.toLowerCase()) || (/^[A-Z]/.test(w) && f.proper.has(wordsOf(w)[0] ?? '')))) core = ''
  if (!core) return { text: '', removed }
  if (/^[A-Z]/.test(original) || !label) core = core[0].toUpperCase() + core.slice(1)
  return { text: core + (stop || (label ? '' : '.')), removed }
}

// ───────── The whole document ─────────

export const HEADING_FOR: Record<SectionKind, string> = { hero: '', text: 'About', services: 'What we offer', steps: 'How it works', pricing: 'Prices', faq: 'Questions', gallery: 'Gallery', cta: 'Get in touch', contact: 'Contact' }

export interface MendOptions {
  /** The site as it stood before this turn. Its text was already accepted and is left alone. */
  base?: SiteDocument | null
  constraints?: ReadonlyArray<Constraint>
}

export interface MendResult {
  /** What to tell the person was left out. */
  notes: string[]
  /** The mend could not be finished on a draft that was sound, so the draft is back as it came,
   *  unchecked. The caller must not save it as if it had passed. */
  failed: boolean
  /** Only stock phrases were found, no invented facts. */
  fillerOnly: boolean
}

/** A price as a card may show it, the same shape the parser accepts. */
const PRICE_TEXT = /^[$€£]\s?\d{1,6}(?:[.,]\d{1,2})?$/

const sound_ = (doc: SiteDocument) => {
  const issues: string[] = []
  return !!parseDocument(JSON.parse(JSON.stringify(doc)), issues) && !issues.length && !semanticIssues(doc).length
}

/** A sentence does not end at "Est.", "No.", "Approx." or "9 a.m." when the line carries on. */
const ABBREVIATION = /(?:^|[\s(])(?:No|Est|Approx|St|Rd|Ave|Mr|Mrs|Ms|Dr|Tel|Ext|e\.g|i\.e|vs|a\.m|p\.m|Mon|Tues?|Weds?|Thu(?:rs?)?|Fri|Sat|Sun|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.$/i
export function sentences(t: string): string[] {
  const out: string[] = []
  for (const part of t.trim().split(/(?<=[.!?])\s+/)) {
    const last = out[out.length - 1]
    if (last !== undefined && ABBREVIATION.test(last) && (!/[ap]\.m\.$/i.test(last) || !/^[A-Z]/.test(part))) out[out.length - 1] = `${last} ${part}`
    else out.push(part)
  }
  return out
}

const squash = (t: string) => plainChars(t).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '')

/** Takes out of `doc`, in place, every detail the person did not give, and says what went. */
export function mendInvented(doc: SiteDocument, supplied: string, opts: MendOptions = {}): MendResult {
  const before = JSON.stringify(doc)
  let wasSound = false
  try {
    wasSound = sound_(doc)
    const out = mendDocument(doc, supplied, opts, before)
    if (out) return { ...out, failed: false }
  } catch {
    // Falls through: the draft goes back as it came.
  }
  for (const key of Object.keys(doc)) delete (doc as unknown as Record<string, unknown>)[key]
  Object.assign(doc, JSON.parse(before) as SiteDocument)
  return { notes: [], failed: wasSound, fillerOnly: false }
}

/** The notes alone, in the style of keepSupportedFaq ("Left out 3 detail(s) you didn't give me, such as ..."). */
export function leaveOutInvented(doc: SiteDocument, supplied: string, opts: MendOptions = {}): string[] {
  return mendInvented(doc, supplied, opts).notes
}

/** How to reach the business, in the person's own details and nothing else. */
export function reachLine(supplied: string, name: string, forbidden: ReadonlySet<Constraint['kind']>): string {
  const parts: string[] = []
  const street = supplied.match(new RegExp(STREET_RE.source))?.[0].trim().replace(/[.,]+$/, '')
  const phone = supplied.match(/(?:phone|call|tel|telephone|mobile|ring|text)[^\d\n+]{0,12}(\+?\d[\d\s().-]{5,}\d)/i)?.[1] ?? findPhones(supplied)[0]
  const email = supplied.match(new RegExp(EMAIL_RE.source, 'i'))?.[0]
  if (street) parts.push(`Find us at ${street}.`)
  // A phone number never starts in the sentence before it ("$20. 555-0138").
  const number = phone?.trim().split(/(?<=\d)[.!?]\s+(?=\d)/).pop()
  if (number && !forbidden.has('forbid_phone')) parts.push(`Call ${number}.`)
  if (email && !forbidden.has('forbid_email')) parts.push(`Email ${email}.`)
  return parts.length ? parts.join(' ') : `Get in touch with ${name}.`
}

function mendDocument(doc: SiteDocument, given: string, opts: MendOptions, before: string): { notes: string[]; fillerOnly: boolean } | null {
  const base = opts.base ?? null
  const supplied = plainChars(given)
  // Picture briefs and the purpose line are the model's own notes, not text the person accepted.
  const onPage = base ? allText({ ...base, purpose: '', page: { ...base.page, sections: base.page.sections.map(x => ({ ...x, photo: undefined, items: x.items?.map(it => ({ ...it, photo: undefined })) })) } }) : []
  // A name the model chose is not the person's word. It is theirs when they typed it, or when it
  // was already on their site.
  const typed = squash(`${supplied}\n${onPage.join('\n')}`).includes(squash(doc.name)) && squash(doc.name).length > 0
  const f = suppliedFacts(`${supplied}\n${typed ? doc.name : ''}\n${onPage.join('\n')}`)
  const accepted = new Set(onPage.map(t => t.trim()))
  const removed: Mended['removed'] = []
  let renamed = ''
  if (!typed) {
    const m = mendSentence(doc.name, f, true)
    if (m.removed.length) {
      removed.push(...m.removed)
      const purpose = mendSentence(doc.purpose.trim().replace(/[.!?]+$/, ''), f, true)
      const plain = purpose.removed.length ? '' : purpose.text.replace(/^(?:a|an|the)\s+/i, '').slice(0, 60).trim()
      renamed = plain ? `${plain[0].toUpperCase()}${plain.slice(1)}` : 'My business'
      // The page says the new name wherever it said the old one.
      const old = doc.name
      const swap = (t: string) => t.split(old).join(renamed)
      doc.name = renamed
      doc.page.title = swap(doc.page.title)
      doc.page.description = swap(doc.page.description)
      for (const x of doc.page.sections) {
        x.heading = swap(x.heading)
        if (x.body) x.body = swap(x.body)
        for (const it of x.items ?? []) { it.title = swap(it.title); it.body = swap(it.body) }
      }
    }
    f.names.push(doc.name.toLowerCase())
  }
  const label = (t: string) => {
    if (accepted.has(t.trim()) || t.length > TOO_LONG) return t
    const m = mendSentence(t, f, true)
    removed.push(...m.removed)
    return m.text
  }
  /** Words in a line that are the person's, and words that are not. */
  const split = (t: string) => {
    const words = (t.toLowerCase().match(/[a-z][a-z’'-]+/g) ?? []).filter(w => !FUNCTION_WORDS.has(w) && !plainWord(w))
    const theirs = words.filter(w => f.mentions(w) || doc.name.toLowerCase().split(/[^a-z]+/).includes(w))
    return { theirs: theirs.length, other: words.length - theirs.length }
  }
  const prose = (t: string) => {
    if (accepted.has(t.trim()) || t.length > TOO_LONG) return t
    const out: string[] = []
    for (const s of sentences(t)) {
      const m = mendSentence(s, f)
      removed.push(...m.removed)
      if (!m.text) continue
      // A sentence with nothing of the person's in it, and three or more things they never
      // mentioned, is a claim no list has a word for ("Slow-proved dough with San Marzano tomatoes.").
      const share = split(m.text)
      if (!share.theirs && share.other >= 3 && !scan(m.text, f).hard.length) { removed.push({ text: m.text.replace(/[.!?]+$/, ''), family: 'detail' }); continue }
      out.push(m.text)
    }
    return out.join(' ')
  }
  /** The person's own clause that says the most about a card, as they wrote it. */
  const ASKING = /\b(?:web ?site|site|web ?page|page|build|make me|create|i want|i need|i'd like|please|my answers|can you|could you)\b/i
  const clauses = supplied.split(/[.!?;]+(?:\s+|$)|\n+|,\s+/).map(c => c.trim().replace(/^(?:and|or|plus)\s+/i, '')).filter(c => c.length >= 4 && c.length <= 160)
  const telling = clauses.filter(c => !ASKING.test(c))
  const has = (clause: string, word: string) => { const have = new Set(wordsOf(clause).flatMap(forms)); return forms(word).some(x => have.has(x)) }
  const ownWords = (title: string, others: string[]) => {
    const want = wordsOf(title).filter(w => !SMALL.has(w))
    let best = ''
    let score = 0
    for (const c of telling) {
      const n = want.filter(w => has(c, w)).length
      if (n > score) { best = c; score = n }
    }
    if (!want.length || score * 2 < want.length) return ''
    // Not when it is long, a piece of a long sentence, or really about another card.
    const whole = supplied.split(/[.!?;]+(?:\s+|$)|\n+/).find(x => x.includes(best)) ?? best
    if (best.length > 90 || (whole.length > 120 && whole.trim() !== best) || others.some(o => o && o.toLowerCase() !== title.toLowerCase() && wordsOf(o).filter(w => !SMALL.has(w)).every(w => has(best, w)) && wordsOf(o).some(w => !SMALL.has(w) && !want.includes(w)))) return ''
    return `${best[0].toUpperCase()}${best.slice(1)}.`
  }
  const withPrice = (price: string) => {
    const amount = price.match(/\d+(?:[.,]\d+)?/)?.[0]
    if (!amount) return []
    const priced = new RegExp(`[$£€]\\s?${amount.replace('.', '\\.')}(?!\\d|[.,]\\d)`)
    return telling.filter(c => priced.test(c)).map(c => ({ clause: c, at: c.search(priced) }))
  }
  /** What the person called the thing they gave this price for ("Single kayak $25 an hour"). */
  const pricedAs = (price: string) => {
    for (const { clause, at } of withPrice(price)) {
      const name = clause.slice(0, at).replace(/^(?:a|an|the|our|and|or)\s+/i, '').replace(/[\s:=–—-]+$/, '').replace(/\s+(?:costs?|is|are|for|from|at|only|just)$/i, '').trim()
      if (name && contentWords(name) >= 1 && !scan(name, f).hits.length) return `${name[0].toUpperCase()}${name.slice(1)}`
    }
    return ''
  }
  /** "Free" is a price too: it stays only where the person said that thing is free. */
  const freeSaid = (title: string) => clauses.some(c => /\bfree\b|\bno charge\b|\bcomplimentary\b|\bon the house\b/i.test(c) && !ABOUT_THE_SITE.test(c) && wordsOf(title).some(w => !SMALL.has(w) && has(c, w)))
  /** What a price is for ("per hour") stays only when the person wrote it beside that price. */
  const unitSaid = (unit: string, price: string) => {
    const want = wordsOf(unit).filter(w => !/^(?:per|a|an|each|every|for|the|from)$/.test(w))
    const near = withPrice(price).map(x => x.clause)
    // Written straight after the price, as a card shows it, is beside it too.
    const amount = price.match(/\d+(?:[.,]\d+)?/)?.[0] ?? ''
    if (amount && new RegExp(`${amount.replace('.', '\\.')}\\s*${unit.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![A-Za-z])`, 'i').test(`${supplied}\n${onPage.join('\n')}`)) return true
    // "From" is theirs only where they wrote it before that very price.
    if (/^from$/i.test(unit.trim())) return new RegExp(`\\bfrom\\s+(?:only\\s+|just\\s+)?[$£€]\\s?${amount.replace('.', '\\.')}(?!\\d)`, 'i').test(supplied)
    if (!want.length) return near.some(c => /\b(?:each|per|every|apiece)\b/i.test(c))
    // One "a night" covers every price in its sentence: "Double £95 a night, twin £95, single £70".
    const priced = new RegExp(`[$£€]\\s?${amount.replace('.', '\\.')}(?!\\d|[.,]\\d)`)
    return near.some(c => want.every(w => has(c, w))) || supplied.split(/[.!?]+(?:\s+|$)|\n+/).some(c => priced.test(c) && want.every(w => has(c, w)))
  }
  const forbidden = new Set((opts.constraints ?? []).filter(c => c.active).map(c => c.kind))
  const howToReach = () => reachLine(supplied, doc.name, forbidden)
  const plainLine = () => {
    const purpose = doc.purpose.trim().replace(/[.!?]+$/, '')
    return purpose && !scan(purpose, f).hits.length ? `${purpose}.` : `${doc.name}.`
  }
  /** Cards that say only what the person gave, for a list the page cannot do without. */
  const plainCards = (): Item[] => [{ title: 'Get in touch', body: howToReach() }, { title: doc.name, body: plainLine() }]
  /** The person's own prices as cards, for a price list that lost every card it had. */
  const ownPrices = (): Item[] => {
    const out: Item[] = []
    for (const m of supplied.matchAll(new RegExp(PRICE_RE.source, 'gi'))) {
      const price = m[0].match(/[$£€]\s?\d{1,6}(?:\.\d{1,2})?/)?.[0] ?? ''
      if (!PRICE_TEXT.test(price) || forbidden.has('forbid_prices')) continue
      const title = pricedAs(price)
      if (title && title.length <= 60 && !out.some(it => it.title === title)) out.push({ title, body: `${title}.`, price })
    }
    return out.slice(0, LIMITS.maxItems)
  }
  const baseSection = (id: string) => base?.page.sections.find(s => s.id === id)

  doc.page.title = label(doc.page.title) || doc.name
  doc.page.description = prose(doc.page.description) || plainLine()
  if (doc.highlights) {
    const hs: string[] = []
    for (const h of doc.highlights) {
      const kept = label(h)
      if (!kept) continue
      // A highlight with nothing of the person's in it is a claim of its own ("Sourdough", "Free quotes").
      const share = split(kept)
      if (!accepted.has(h.trim()) && !share.theirs && share.other && !scan(kept, f).hard.length) { removed.push({ text: kept, family: 'detail' }); continue }
      if (!hs.some(x => x.toLowerCase() === kept.toLowerCase())) hs.push(kept)
    }
    if (hs.length) doc.highlights = hs
    else delete doc.highlights
  }
  const emptied: Section[] = []
  const lost = new Map<Section, number>()
  let cards = 0
  let answers = 0
  for (const x of doc.page.sections) {
    const was = baseSection(x.id)
    x.heading = label(x.heading) || was?.heading || (x.kind === 'hero' ? doc.name : HEADING_FOR[x.kind])
    if (x.eyebrow) { const e = label(x.eyebrow); if (e) x.eyebrow = e; else delete x.eyebrow }
    if (x.link) x.link.label = label(x.link.label) || 'Learn more'
    if (x.body !== undefined) {
      const body = prose(x.body)
      if (body) x.body = body
      else if (was?.body) x.body = was.body
      else if (KIND_RULES[x.kind].body !== 'required') delete x.body
      else if (x.kind === 'contact') x.body = howToReach()
      else { x.body = plainLine(); emptied.push(x) }
    }
    if (!x.items) continue
    const faq = x.kind === 'faq'
    const priced = KIND_RULES[x.kind].itemRequired.includes('price')
    const titles = x.items.map(it => it.title)
    const results: Array<{ item: Item | null; ok: boolean }> = []
    for (const original of x.items) {
      const it = { ...original }
      const old = was?.items?.find(b => b.title === original.title)
      it.title = label(it.title)
      // A card showing one of the person's prices is theirs even when its name was not.
      if (!it.title && it.price && !faq && !/^free$/i.test(it.price.trim())) it.title = pricedAs(it.price)
      it.body = prose(it.body)
      // A question may use a word the person did not, when its answer is all theirs.
      if (faq && !it.title && it.body && it.body === original.body.trim()) it.title = original.title
      if (it.tag && label(it.tag) !== it.tag) delete it.tag
      if (it.price && /^free$/i.test(it.price.trim()) && old?.price !== it.price && !freeSaid(original.title)) {
        removed.push({ text: `${original.title}: ${it.price}`, family: 'detail' })
        delete it.price
        delete it.unit
      }
      if (it.unit && old?.unit !== it.unit && (label(it.unit) !== it.unit || !it.price || !unitSaid(it.unit, it.price))) {
        if (label(it.unit) === it.unit) removed.push({ text: it.unit, family: 'detail' })
        delete it.unit
      }
      // A card with no word of the person's, and no price of theirs, is one they never asked for.
      const share = split(`${it.title} ${it.body}`)
      if (!faq && it.title && !old && !it.price && !share.theirs && share.other) {
        removed.push({ text: it.title, family: 'detail' })
        results.push({ item: null, ok: false })
        continue
      }
      // On an edit, a card whose new text is gone keeps the text it had.
      if (it.title && !it.body) it.body = old?.body ?? ''
      // A card whose text is gone falls back to what the person wrote about it. A card that shows
      // a price keeps it, with its own name as the text, so the price is not said twice.
      if (it.title && !it.body && !faq) {
        const own = it.price ? '' : ownWords(it.title, titles)
        if (own && !scan(own, f).hits.length) it.body = own
        else if (it.price) it.body = `${it.title.replace(/[.!?]+$/, '')}.`
      }
      // A price list shows only cards with a price.
      if (priced && !it.price) results.push({ item: null, ok: false })
      else if (it.title && it.body) results.push({ item: it, ok: true })
      else if (it.title && !faq) results.push({ item: { ...it, body: `${it.title.replace(/[.!?]+$/, '')}.` }, ok: false })
      else results.push({ item: null, ok: false })
    }
    // Two cards that now carry the same name are one card.
    const seen = new Map<string, { item: Item | null; ok: boolean }>()
    for (const r of results) {
      if (!r.item) continue
      const key = r.item.title.trim().toLowerCase()
      const first = seen.get(key)
      if (!first) { seen.set(key, r); continue }
      // The one that shows the person's price is the one that stays.
      const drop = r.item.price && !first.item?.price ? first : r
      if (drop === first) seen.set(key, r)
      drop.item = null
      drop.ok = false
    }
    // A card or answer with nothing of the person's in it goes. When the list would get too short,
    // a card whose name is honest stays, carrying only that name. A list with nothing honest in
    // it goes as a section.
    const min = Math.max(1, KIND_RULES[x.kind].items?.[0] ?? 1)
    let spare = Math.max(0, min - results.filter(r => r.ok).length)
    const stay = results.filter(r => r.item && (r.ok || spare-- > 0)).map(r => r.item as Item)
    // A list that goes whole is reported once, as a section.
    if (!stay.length) { emptied.push(x); lost.set(x, results.length); continue }
    if (faq) answers += results.length - stay.length
    else cards += results.length - stay.length
    // Steps need two: the second says how to reach the business, in the person's own details.
    for (const extra of plainCards()) if (stay.length < min && !stay.some(it => it.title === extra.title)) stay.push(extra)
    x.items = stay
  }
  // A section left with nothing of the person's goes, when the page keeps enough sections.
  const gone: string[] = []
  for (const x of emptied) {
    // On an edit, a section that was already on the site goes back to how it stood.
    const was = baseSection(x.id)
    if (was) { Object.assign(x, JSON.parse(JSON.stringify(was)) as Section); continue }
    if (x === doc.page.sections[0] || doc.page.sections.length - 1 < LIMITS.minSections) {
      // The page needs this section, so it keeps only what the person's words can fill.
      if (x.kind === 'faq') answers += lost.get(x) ?? 0
      else cards += lost.get(x) ?? 0
      if (x.kind === 'faq') x.items = [{ title: 'How do I get in touch?', body: howToReach() }]
      else if (x.kind === 'pricing') {
        // A price list keeps the person's own prices. With none, it becomes a plain list.
        const own = ownPrices()
        if (own.length) x.items = own
        else { x.kind = 'services'; x.layout = 'cards'; x.heading = HEADING_FOR.services; x.items = plainCards().slice(0, 1) }
      } else if (x.items) x.items = plainCards().slice(0, Math.max(1, KIND_RULES[x.kind].items?.[0] ?? 1))
      continue
    }
    doc.page.sections = doc.page.sections.filter(s => s !== x)
    gone.push(x.heading)
  }
  // Two sections of one kind that fell back to the same heading read as one.
  for (const x of [...doc.page.sections]) {
    if (x.heading !== HEADING_FOR[x.kind] || !x.heading || baseSection(x.id) || x.kind === 'contact' || x.kind === 'cta') continue
    const at = doc.page.sections.indexOf(x)
    const first = doc.page.sections.find((s, i) => i < at && s.kind === x.kind && s.heading === x.heading)
    if (!first || doc.page.sections.length - 1 < LIMITS.minSections) continue
    const body = [first.body, x.body].filter(Boolean).join(' ')
    const items = [...(first.items ?? []), ...(x.items ?? []).filter(it => !(first.items ?? []).some(o => o.title.toLowerCase() === it.title.toLowerCase()))]
    if (body.length > LIMITS.maxBody || items.length > (KIND_RULES[x.kind].items?.[1] ?? 0)) continue
    if (body) first.body = body
    if (first.items || x.items) first.items = items
    doc.page.sections = doc.page.sections.filter(s => s !== x)
  }
  const ids = doc.page.sections.map(s => s.id)
  for (const x of doc.page.sections) {
    if (!x.link || (ids.includes(x.link.targetId) && x.link.targetId !== x.id)) continue
    const target = doc.page.sections.find(s => s.kind === 'contact' && s.id !== x.id)?.id ?? [...ids].reverse().find(id => id !== x.id)
    if (target) x.link.targetId = target
    else delete x.link
  }

  // A mended page has to pass every strict check the draft passed.
  if (JSON.stringify(doc) === before) return { notes: [], fillerOnly: false }
  if (!sound_(doc)) return null
  const left = allText(doc).join('\n').toLowerCase()
  const quoted = (texts: string[]) => {
    const all = [...new Set(texts.map(t => t.trim().toLowerCase().slice(0, 28)))]
    // Examples that are gone from the page come first: "marina" is a poor example when the
    // person's own "3 Marina Road" is still there.
    const seen = [...all.filter(t => !left.includes(t)), ...all.filter(t => left.includes(t))].slice(0, 3).sort((a, b) => all.indexOf(a) - all.indexOf(b)).map(t => `“${t}”`)
    return seen.length > 1 ? `${seen.slice(0, -1).join(', ')} and ${seen[seen.length - 1]}` : seen[0] ?? ''
  }
  const notes: string[] = []
  const details = removed.filter(r => r.family === 'detail')
  const filler = removed.filter(r => r.family === 'filler')
  if (details.length) notes.push(`Left out ${details.length} detail(s) you didn't give me, such as ${quoted(details.map(d => d.text))}. Tell me any that are true and I'll add them.`)
  if (filler.length) notes.push(`Left out ${filler.length} stock phrase(s) any business could use, such as ${quoted(filler.map(d => d.text))}.`)
  if (gone.length) notes.push(`Left out ${gone.length} section(s) with nothing of yours in them.`)
  if (cards) notes.push(`Left out ${cards} card(s) with nothing of yours in them.`)
  if (answers) notes.push(`Left out ${answers} FAQ answer(s) that weren't in your own words.`)
  if (renamed) notes.unshift(`I called the site “${renamed}” for now. Tell me its name and I'll use it.`)
  return { notes: notes.slice(0, LIMITS.maxAssumptions), fillerOnly: !details.length && !gone.length && !cards && !answers && !renamed && filler.length > 0 }
}
