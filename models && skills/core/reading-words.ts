/**
 * How common English words sound: what the reading net (reading-net.ts) learns spelling from, and what is looked up
 * first. Written by hand for this project.
 *
 * One letter per sound:  a cat · e bed · i sit · o hot · u cup · A day · E see · I my · O go · U too · c law · Q book ·
 * W cow · Y boy · R her · @ (a)bout   and   p b t d k g f v s z h m n l r w y · T thin · D then · S she · Z vision ·
 * C chin · J jam · N sing.  A quote mark stands before the vowel that is said strongest, in words of two beats or more.
 */
export const SPOKEN_WORDS: Record<string, string> = Object.fromEntries(`
the D@|of uv|and and|to tU|a @|in in|is iz|it it|you yU|that Dat|he hE|was wuz|for fcr|on on|are or|with wiD|as az|his hiz
they DA|be bE|at at|one wun|have hav|this Dis|from frum|or cr|had had|by bI|not not|but but|what wut|some sum|we wE|can kan
out Wt|other 'uDR|were wR|all cl|there Der|when wen|up up|use yUz|your ycr|how hW|said sed|an an|each EC|she SE|which wiC
do dU|their Der|time tIm|if if|will wil|way wA|about @b'Wt|many m'enE|then Den|them Dem|write rIt|would wQd|like lIk|so sO
these DEz|her hR|long lcN|make mAk|thing TiN|see sE|him him|two tU|has haz|look lQk|more mcr|day dA|could kQd|go gO|come kum
did did|number n'umbR|sound sWnd|no nO|most mOst|people p'Ep@l|my mI|over 'OvR|know nO|water w'ctR|than Dan|call kcl
first fRst|who hU|may mA|down dWn|side sId|been bin|now nW|find fInd|any 'enE|new nU|work wRk|part port|take tAk|get get
place plAs|made mAd|live liv|where wer|after 'aftR|back bak|little l'it@l|only 'OnlE|round rWnd|man man|year yEr|came kAm
show SO|every 'evrE|good gQd|me mE|give giv|our Wr|under 'undR|name nAm|very v'erE|through TrU|just Just|form fcrm
sentence s'ent@ns|great grAt|think TiNk|say sA|help help|low lO|line lIn|differ d'ifR|turn tRn|cause kcz|much muC|mean mEn
before bif'cr|move mUv|right rIt|boy bY|old Old|too tU|same sAm|tell tel|does duz|set set|three TrE|want wont|air er
well wel|also 'clsO|play plA|small smcl|end end|put pQt|home hOm|read rEd|hand hand|port pcrt|large lorJ|spell spel
add ad|even 'Ev@n|land land|here hEr|must must|big big|high hI|such suC|follow f'olO|act akt|why wI|ask ask|men men
change CAnJ|went went|light lIt|kind kInd|off cf|need nEd|house hWs|picture p'ikCR|try trI|us us|again @g'en
animal 'an@m@l|point pYnt|mother m'uDR|world wRld|near nEr|build bild|self self|earth RT|father f'oDR|head hed|stand stand
own On|page pAJ|should SQd|country k'untrE|found fWnd|answer 'ansR|school skUl|grow grO|study st'udE|still stil|learn lRn
plant plant|cover k'uvR|food fUd|sun sun|four fcr|between bitw'En|state stAt|keep kEp|eye I|never n'evR|last last|let let
thought Tct|city s'itE|tree trE|cross krcs|farm form|hard hord|start stort|might mIt|story st'crE|saw sc|far for|sea sE
draw drc|left left|late lAt|run run|while wIl|press pres|close klOz|night nIt|real rEl|life lIf|few fyU|north ncrT|open 'Op@n
seem sEm|together t@g'eDR|next nekst|white wIt|children C'ildr@n|begin big'in|got got|walk wck|example igz'amp@l|ease Ez
paper p'ApR|group grUp|always 'clwAz|music my'Uzik|those DOz|both bOT|mark mork|often 'cf@n|letter l'etR|until @nt'il
mile mIl|river r'ivR|car kor|feet fEt|care ker|second s'ek@nd|book bQk|carry k'erE|took tQk|science s'I@ns|eat Et|room rUm
friend frend|began big'an|idea Id'E@|fish fiS|mountain m'Wnt@n|stop stop|once wuns|base bAs|hear hEr|horse hcrs|cut kut
sure SQr|watch woC|color k'ulR|face fAs|wood wQd|main mAn|enough in'uf|plain plAn|girl gRl|usual y'UZU@l|young yuN
ready r'edE|above @b'uv|ever 'evR|red red|list list|though DO|feel fEl|talk tck|bird bRd|soon sUn|body b'odE|dog dcg
family f'am@lE|direct dir'ekt|leave lEv|song scN|measure m'eZR|door dcr|product pr'odukt|black blak|short Scrt|class klas
wind wind|question kw'esC@n|happen h'ap@n|complete k@mpl'Et|ship Sip|area 'erE@|half haf|rock rok|order 'crdR|fire f'IR
south sWT|problem pr'obl@m|piece pEs|told tOld|knew nU|pass pas|since sins|top top|whole hOl|king kiN|space spAs|heard hRd
best best|hour Wr|better b'etR|true trU|during d'QriN|hundred h'undr@d|five fIv|remember rim'embR|step step|early 'RlE
hold hOld|west west|ground grWnd|interest 'intrist|reach rEC|fast fast|verb vRb|sing siN|listen l'is@n|six siks|table t'Ab@l
travel tr'av@l|less les|morning m'crniN|ten ten|simple s'imp@l|several s'evr@l|toward t@w'crd|war wcr|lay lA
against @g'enst|pattern p'atRn|slow slO|center s'entR|love luv|person p'Rs@n|money m'unE|serve sRv|appear @p'Er|road rOd
map map|rain rAn|rule rUl|govern g'uvRn|pull pQl|cold kOld|notice n'Otis|voice vYs|unit y'Unit|power p'WR|town tWn
fine fIn|certain s'Rt@n|fly flI|fall fcl|lead lEd|cry krI|dark dork|machine m@S'En|note nOt|wait wAt|plan plan|figure f'igyR
star stor|box boks|noun nWn|field fEld|rest rest|correct kR'ekt|able 'Ab@l|pound pWnd|done dun|beauty by'UtE|drive drIv
stood stQd|contain k@nt'An|front frunt|teach tEC|week wEk|final f'In@l|gave gAv|green grEn|quick kwik|develop div'el@p
ocean 'OS@n|warm wcrm|free frE|minute m'in@t|strong strcN|special sp'eS@l|mind mInd|behind bih'Ind|clear klEr|tail tAl
produce pr@d'Us|fact fakt|street strEt|inch inC|multiply m'ult@plI|nothing n'uTiN|course kcrs|stay stA|wheel wEl|full fQl
force fcrs|blue blU|object 'obJikt|decide dis'Id|surface s'Rf@s|deep dEp|moon mUn|island 'Il@nd|foot fQt|system s'ist@m
busy b'izE|test test|record r'ekRd|boat bOt|common k'om@n|gold gOld|possible p'os@b@l|plane plAn|dry drI|wonder w'undR
laugh laf|thousand T'Wz@nd|ago @g'O|ran ran|check Cek|game gAm|shape SAp|hot hot|miss mis|brought brct|heat hEt|snow snO
tire t'IR|bring briN|yes yes|distant d'ist@nt|fill fil|east Est|paint pAnt|language l'aNgwiJ|among @m'uN|grand grand
ball bcl|yet yet|wave wAv|drop drop|heart hort|present pr'ez@nt|heavy h'evE|dance dans|engine 'enJ@n|position p@z'iS@n
arm orm|wide wId|sail sAl|material m@t'ErE@l|size sIz|vary v'erE|settle s'et@l|speak spEk|weight wAt|general J'enR@l
ice Is|matter m'atR|circle s'Rk@l|pair per|include inkl'Ud|divide div'Id|felt felt|perhaps pRh'aps|pick pik|sudden s'ud@n
count kWnt|square skwer|reason r'Ez@n|length leNT|represent repriz'ent|art ort|subject s'ubJikt|region r'EJ@n|energy 'enRJE
hunt hunt|probable pr'ob@b@l|bed bed|brother br'uDR|egg eg|ride rId|cell sel|believe bil'Ev|fraction fr'akS@n
forest f'crist|sit sit|race rAs|window w'indO|store stcr|summer s'umR|train trAn|sleep slEp|prove prUv|leg leg
exercise 'eksRsIz|wall wcl|catch kaC|mount mWnt|wish wiS|sky skI|board bcrd|joy JY|winter w'intR|wild wIld
instrument 'instr@m@nt|kept kept|glass glas|grass gras|cow kW|job Job|edge eJ|sign sIn|visit v'izit|past past|soft scft
fun fun|bright brIt|gas gas|weather w'eDR|month munT|million m'ily@n|bear ber|finish f'iniS|happy h'apE|hope hOp|flower fl'WR
strange strAnJ|gone gcn|jump Jump|baby b'AbE|eight At|village v'iliJ|meet mEt|root rUt|buy bI|raise rAz|solve solv
metal m'et@l|whether w'eDR|push pQS|seven s'ev@n|paragraph p'er@graf|third TRd|shall Sal|held held|hair her|describe diskr'Ib
cook kQk|floor flcr|either 'EDR|result riz'ult|burn bRn|hill hil|safe sAf|cat kat|century s'enC@rE|consider k@ns'idR
type tIp|law lc|bit bit|coast kOst|copy k'opE|phrase frAz|silent s'Il@nt|tall tcl|sand sand|soil sYl|roll rOl
temperature t'empR@CR|finger f'iNgR|industry 'ind@strE|value v'alyU|fight fIt|lie lI|beat bEt|excite iks'It|natural n'aCR@l
view vyU|sense sens|ear Er|else els|quite kwIt|broke brOk|case kAs|middle m'id@l|kill kil|son sun|lake lAk|moment m'Om@nt
scale skAl|loud lWd|spring spriN|observe @bz'Rv|child CIld|straight strAt|consonant k'ons@n@nt|nation n'AS@n
dictionary d'ikS@nerE|milk milk|speed spEd|method m'eT@d|organ 'crg@n|pay pA|age AJ|section s'ekS@n|dress dres|cloud klWd
surprise s@pr'Iz|quiet kw'I@t|stone stOn|tiny t'InE|climb klIm|cool kUl|design diz'In|poor pcr|lot lot
experiment iksp'er@m@nt|bottom b'ot@m|key kE|iron 'IRn|single s'iNg@l|stick stik|flat flat|twenty tw'entE|skin skin|smile smIl
crease krEs|hole hOl|trade trAd|melody m'el@dE|trip trip|office 'cfis|receive ris'Ev|row rO|mouth mWT|exact igz'akt
symbol s'imb@l|die dI|least lEst|trouble tr'ub@l|shout SWt|except iks'ept|wrote rOt|seed sEd|tone tOn|join JYn
suggest s@gJ'est|clean klEn|break brAk|lady l'AdE|yard yord|rise rIz|bad bad|blow blO|oil Yl|blood blud|touch tuC
cent sent|mix miks|team tEm|wire w'IR|cost kcst|lost lcst|brown brWn|wear wer|garden g'ord@n|equal 'Ekw@l|sent sent
choose CUz|fell fel|fit fit|flow flO|fair fer|bank baNk|collect k@l'ekt|save sAv|control k@ntr'Ol|gentle J'ent@l
woman w'Qm@n|women w'im@n|captain k'apt@n|practice pr'aktis|separate s'epR@t|difficult d'ifik@lt|doctor d'oktR|please plEz
protect pr@t'ekt|noon nUn|whose hUz|locate l'OkAt|ring riN|character k'er@ktR|insect 'insekt|caught kct|period p'ErE@d
indicate 'indikAt|radio r'AdEO|human hy'Um@n|history h'istRE|effect if'ekt|electric il'ektrik|expect iksp'ekt|bone bOn
imagine im'aJ@n|provide pr@v'Id|agree @gr'E|thus Dus|capital k'ap@t@l|chair Cer|danger d'AnJR|fruit frUt|rich riC|thick Tik
soldier s'OlJR|process pr'oses|operate 'opRAt|guess ges|necessary n'es@serE|sharp Sorp|wing wiN|create krE'At|neighbor n'AbR
wash woS|bat bat|rather r'aDR|crowd krWd|corn kcrn|compare k@mp'er|poem p'O@m|string striN|bell bel|depend dip'end|meat mEt
tube tUb|famous f'Am@s|dollar d'olR|stream strEm|fear fEr|sight sIt|thin Tin|triangle tr'IaNg@l|planet pl'anit|hurry h'RE
chief CEf|colony k'ol@nE|clock klok|mine mIn|tie tI|enter 'entR|major m'AJR|fresh freS|search sRC|send send|yellow y'elO
gun gun|allow @l'W|print print|dead ded|spot spot|desert d'ezRt|suit sUt|current k'R@nt|lift lift|rose rOz|continue k@nt'inyU
block blok|chart Cort|hat hat|sell sel|success s@ks'es|company k'ump@nE|event iv'ent|particular pRt'iky@lR|deal dEl|swim swim
term tRm|opposite 'op@zit|wife wIf|shoe SU|shoulder S'OldR|spread spred|arrange Rr'AnJ|camp kamp|invent inv'ent|cotton k'ot@n
born bcrn|determine dit'Rm@n|quart kwcrt|nine nIn|truck truk|noise nYz|level l'ev@l|chance Cans|gather g'aDR|shop Sop
stretch streC|throw TrO|shine SIn|property pr'opRtE|column k'ol@m|select sil'ekt|wrong rcN|gray grA|repeat rip'Et
require rikw'IR|broad brcd|prepare prip'er|salt sclt|nose nOz|plural pl'Qr@l|anger 'aNgR|claim klAm|oxygen 'oksiJ@n
sugar S'QgR|death deT|pretty pr'itE|skill skil|season s'Ez@n|solution s@l'US@n|magnet m'agn@t|silver s'ilvR|thank TaNk
branch branC|match maC|suffix s'ufiks|fig fig|afraid @fr'Ad|huge hyUJ|sister s'istR|steel stEl|discuss disk'us|forward f'crwRd
similar s'im@lR|guide gId|experience iksp'ErE@ns|score skcr|apple 'ap@l|bought bct|pitch piC|coat kOt|mass mas|card kord
band band|rope rOp|slip slip|win win|dream drEm|evening 'EvniN|condition k@nd'iS@n|feed fEd|tool tUl|total t'Ot@l
basic b'Asik|smell smel|valley v'alE|nor ncr|double d'ub@l|seat sEt|arrive Rr'Iv|master m'astR|track trak|parent p'er@nt
shore Scr|division div'iZ@n|sheet SEt|substance s'ubst@ns|favor f'AvR|connect k@n'ekt|post pOst|spend spend|chord kcrd|fat fat
glad glad|original Rr'iJ@n@l|share Ser|station st'AS@n|dad dad|bread bred|charge CorJ|proper pr'opR|bar bor|offer 'cfR
segment s'egm@nt|slave slAv|duck duk|instant 'inst@nt|market m'orkit|degree digr'E|populate p'opy@lAt|chick Cik|dear dEr
enemy 'en@mE|reply ripl'I|drink driNk|occur @k'R|support s@p'crt|speech spEC|nature n'ACR|range rAnJ|steam stEm|motion m'OS@n
path paT|liquid l'ikwid|log lcg|meant ment|teeth tET|shell Sel|neck nek|hello h@l'O|hi hI|hey hA|okay Ok'A|ok Ok'A
sorry s'orE|thanks TaNks|today t@d'A|tomorrow t@m'orO|yesterday y'estRdA|monday m'undA|tuesday t'UzdA|wednesday w'enzdA
thursday T'RzdA|friday fr'IdA|saturday s'atRdA|sunday s'undA|january J'anyUerE|february f'ebyUerE|march morC|april 'Apr@l
june JUn|july J@l'I|august 'cg@st|september sept'embR|october okt'ObR|november nOv'embR|december dis'embR|eleven il'ev@n
twelve twelv|thirteen TRt'En|fifteen fift'En|eighteen At'En|thirty T'RtE|forty f'crtE|fifty f'iftE|eighty 'AtE|zero z'ErO
billion b'ily@n|percent pRs'ent|computer k@mpy'UtR|neuron n'Qron|neural n'Qr@l|network n'etwRk|brain brAn|agent 'AJ@nt
assistant @s'ist@nt|intelligence int'el@J@ns|artificial ort@f'iS@l|memory m'emRE|model m'od@l|file fIl|folder f'OldR
internet 'intRnet|website w'ebsIt|email 'EmAl|password p'aswRd|screen skrEn|keyboard k'Ebcrd|software s'cftwer|code kOd
data d'At@|program pr'Ogram|internal int'Rn@l|error 'erR|update 'updAt|download d'WnlOd|message m'esiJ|button b'ut@n|click klik
settings s'etiNz|because bik'cz|without wiD'Wt|within wiD'in|something s'umTiN|anything 'enETiN|everything 'evrETiN
someone s'umwun|really r'ElE|actually 'akCU@lE|probably pr'ob@blE|maybe m'AbE|almost 'clmOst|already clr'edE|although clD'O
around Rr'Wnd|into 'intU|being b'EiN|having h'aviN|says sez|isn't 'iz@nt|don't dOnt|won't wOnt|can't kant|didn't d'id@nt
doesn't d'uz@nt|wasn't w'uz@nt|wouldn't w'Qd@nt|couldn't k'Qd@nt|shouldn't S'Qd@nt|i'm Im|i've Iv|i'll Il|i'd Id|you're ycr
you've yUv|you'll yUl|we're wEr|we've wEv|we'll wEl|they're Der|they've DAv|it's its|that's Dats|there's Derz|what's wuts
let's lets|he's hEz|she's SEz|i I|its its|am am|coffee k'cfE|breakfast br'ekf@st|dinner d'inR|lunch lunC|kitchen k'iC@n
chicken C'ik@n|potato p@t'AtO|tomato t@m'AtO|orange 'crinJ|banana b@n'an@|bicycle b'Isik@l|hospital h'ospit@l|medicine m'ed@s@n
health helT|healthy h'elTE|important imp'crt@nt|information infRm'AS@n|beautiful by'Ut@f@l|dangerous d'AnJR@s|delicious dil'iS@s
favorite f'AvR@t|foreign f'cr@n|knife nIf|knock nok|lamb lam|muscle m'us@l|psychology sIk'ol@JE|receipt ris'Et|rhythm r'iD@m
schedule sk'eJ@l|sword scrd|tongue tuN|vegetable v'eJt@b@l|weird wErd|yacht yot|zebra z'Ebr@|technology tekn'ol@JE
photograph f'Ot@graf|telephone t'el@fOn|television t'el@viZ@n|library l'IbrerE|university yUn@v'Rs@tE|government g'uvRm@nt
business b'izn@s|service s'Rvis|student st'Ud@nt|teacher t'ECR|president pr'ez@d@nt|police p@l'Es|public p'ublik|private pr'Iv@t
social s'OS@l|political p@l'itik@l|community k@my'Un@tE|economy ik'on@mE|society s@s'I@tE|culture k'ulCR|activity akt'iv@tE
national n'aS@n@l|international intRn'aS@n@l|future fy'UCR|adventure adv'enCR|creature kr'ECR|treasure tr'eZR|pleasure pl'eZR
decision dis'iZ@n|vision v'iZ@n|version v'RZ@n|mission m'iS@n|permission pRm'iS@n|attention @t'enS@n|action 'akS@n
education eJUk'AS@n|situation siCU'AS@n|conversation konvRs'AS@n|application aplik'AS@n|operation opR'AS@n
fourteen fcrt'En|sixteen sikst'En|seventeen sev@nt'En|nineteen nInt'En|sixty s'ikstE|seventy s'ev@ntE|ninety n'IntE|trillion tr'ily@n|fourth fcrT|fifth fifT
eighth AtT|ninth nInT|twelfth twelfT|twentieth tw'entE@T|mister m'istR|missus m'isiz|versus v'Rs@s|et et|cetera s'etR@|euro y'QrO|penny p'enE|pence pens|cents sents
oh O|o'clock @kl'ok|minus m'In@s|plus plus|equals 'Ekw@lz|times tImz|degrees digr'Ez|dot dot|kilogram k'il@gram|kilometer kil'om@tR|megabyte m'eg@bIt|gigabyte g'ig@bIt|hertz hRts
neuro n'QrO|claw klc|zip zip|linux l'in@ks|javascript J'av@skript|browser br'WzR|server s'RvR|algorithm 'alg@riD@m|digital d'iJ@t@l
video v'idEO|audio 'cdEO|camera k'amr@|phone fOn|online onl'In|user y'UzR|chat Cat|popup p'opup|web web|app ap|net net|task task|plugin pl'ugin
understand undRst'and|strawberry str'cberE|chocolate C'ckl@t|elephant 'el@f@nt|quantum kw'ont@m|galaxy g'al@ksE|ability @b'il@tE|absolutely abs@l'UtlE|according @k'crdiN|address @dr'es
advice @dv'Is|advise @dv'Iz|analysis @n'al@s@s|analyze 'an@lIz|ancient 'AnS@nt|anxious 'aNkS@s|apologize @p'ol@JIz|appreciate @pr'ESEAt|appropriate @pr'OprE@t|available @v'Al@b@l|average 'avriJ
balance b'al@ns|behavior bih'Avy@r|bridge briJ|calculate k'alky@lAt|calendar k'al@ndR|career k@r'Er|celebrate s'el@brAt|challenge C'al@nJ|chemistry k'em@strE|choice CYs|comfortable k'umftRb@l
communicate k@my'Un@kAt|concept k'onsept|confident k'onf@d@nt|connection k@n'ekS@n|cough kcf|cycle s'Ik@l|daughter d'ctR|debt det|define dif'In|definitely d'ef@n@tlE|democracy dim'okr@sE
detail d'EtAl|device div'Is|disease diz'Ez|doubt dWt|dough dO|easy 'EzE|efficient if'iS@nt|emotion im'OS@n|encourage enk'RiJ|environment env'Ir@nm@nt|especially isp'eS@lE|exactly igz'aktlE
explain ikspl'An|express ikspr'es|extra 'ekstr@|failure f'AlyR|fashion f'aS@n|feature f'ECR|function f'uNkS@n|generation JenR'AS@n|genius J'Eny@s|ghost gOst|gravity gr'av@tE|guarantee ger@nt'E
guitar git'or|honest 'on@st|honor 'onR|humor hy'UmR|ignore ign'cr|immediate im'EdE@t|improve impr'Uv|individual ind@v'iJU@l|journey J'RnE|judge JuJ|juice JUs|knowledge n'ol@J
laughter l'aftR|lesson l'es@n|limit l'im@t|logic l'oJik|magic m'aJik|manage m'aniJ|mathematics maT@m'atiks|maximum m'aks@m@m|mechanism m'ek@niz@m|minimum m'in@m@m|mirror m'irR
mystery m'istRE|negative n'eg@tiv|normal n'crm@l|obvious 'obvE@s|opinion @p'iny@n|patient p'AS@nt|percentage pRs'entiJ|perfect p'Rfikt|personality pRs@n'al@tE|philosophy f@l'os@fE|physical f'izik@l
physics f'iziks|pizza p'Ets@|positive p'oz@tiv|possibility pos@b'il@tE|predict prid'ikt|prediction prid'ikS@n|purpose p'Rp@s|quality kw'ol@tE|quantity kw'ont@tE|queue kyU|rough ruf|tough tuf
bough bW|thorough T'RO|random r'and@m|rare rer|recent r'Es@nt|recipe r'es@pE|recommend rek@m'end|relationship ril'AS@nSip|remove rim'Uv|research r'EsRC|response risp'ons|sample s'amp@l|sauce scs|scene sEn
scissors s'izRz|secret s'Ekr@t|security siky'Qr@tE|serious s'irE@s|signal s'ign@l|skeleton sk'el@t@n|smooth smUD|specific sp@s'ifik|stomach st'um@k|strategy str'at@JE|strength streNT|structure str'ukCR
theory T'irE|therefore D'erfcr|thumb Tum|tiger t'IgR|title t'It@l|traffic tr'afik|translate tranzl'At|transport tr'anspcrt|typical t'ipik@l|unique yUn'Ek|universe y'Un@vRs|unknown unn'On|useful y'Usf@l
usually y'UZU@lE|variety vR'I@tE|virtual v'RCU@l|virus v'Ir@s|weekend w'Ekend|welcome w'elk@m|whistle w'is@l|yourself yRs'elf|myself mIs'elf|himself hims'elf|herself hRs'elf|itself its'elf
themselves Dems'elvz|ourselves WRs'elvz|goes gOz|shown SOn|known nOn|written r'it@n|given g'iv@n|taken t'Ak@n|broken br'Ok@n|wizard w'izRd|phoenix f'Eniks|lazy l'AzE|fox foks|quit kwit|quote kwOt
gonna g'un@|wanna w'on@|yeah ya|nope nOp|wow wW|haha hoh'o|bye bI|goodbye gQdb'I|hour's Wrz|tonight t@n'It|awesome 'cs@m|amazing @m'AziN|awful 'cf@l|birthday b'RTdA|christmas kr'ism@s
whisper w'ispR|wheat wEt|whale wAl|mango m'aNgO|pumpkin p'umpkin|garlic g'orlik|umbrella umbr'el@|python p'IToN|database d'At@bAs|kernel k'Rn@l|debian d'ebE@n|terminal t'Rmin@l
install inst'cl|delete dil'Et|battery b'atRE|elevator 'el@vAtR|vacation vAk'AS@n|marriage m'eriJ|bakery b'AkRE|lemonade lem@n'Ad|cabin k'abin|puddle p'ud@l|zachary z'ak@rE|michael m'Ik@l|penguin p'eNgwin
kangaroo kaNgR'U|dragon dr'ag@n|gnome nOm|chaos k'Aos|choir kw'IR|colonel k'Rn@l|pencil p'ens@l|monkey m'uNkE|turkey t'RkE|honey h'unE|hidden h'id@n|label l'Ab@l|local l'Ok@l
global gl'Ob@l|legal l'Eg@l|royal r'Y@l|vowel v'W@l|towel t'W@l|tower t'WR|shower S'WR|weapon w'ep@n|sweater sw'etR|feather f'eDR|leather l'eDR|ahead @h'ed|instead inst'ed|breath breT|breathe brED|heaven h'ev@n
created krE'At@d|creative krE'Ativ|react rE'akt|reality rE'al@tE|piano pE'anO|violin vI@l'in|client kl'I@nt|giant J'I@nt|diet d'I@t|lion l'I@n
`.trim().split(/[|\n]/).map(w => { const at = w.lastIndexOf(' '); return [w.slice(0, at), w.slice(at + 1)]; }));
