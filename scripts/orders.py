import json,re,sys
R='/'.join(sys.argv[1:2]) or '.'
S=json.load(open(R+'/src/data/structure.json'))['chapters']
ab="Gen Ex Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Th 2Th 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1Jn 2Jn 3Jn Jude Rev".split()
B={a:i+1 for i,a in enumerate(ab)}
def seq(t):
    out=[];b=None
    for tok in re.split(r'[;,]\s*',re.sub(r'\s+',' ',t).strip(' ;,')):
        m=re.match(r'^((?:[123])?[A-Z][a-z]+)?\s*(\d+)?(?:-(\d+))?$',tok.strip())
        assert m,tok
        if m[1]: b=B[m[1]]
        a=int(m[2]) if m[2] else 1; z=int(m[3]) if m[3] else (a if m[2] else len(S[b-1]))
        for c in range(a,z+1):
            if out and out[-1][0]==b and out[-1][2]==c-1: out[-1][2]=c
            else: out.append([b,c,c])
    return out
CH=[
("The beginning","Creation, the flood and the scattering of the nations. Job follows, set in the world of the patriarchs, before Abraham is called.",
 "Gen 1-11; Job; Gen 12-50"),
("Out of Egypt","The exodus, the law at Sinai and forty years in the wilderness. Psalm 90, the prayer of Moses, is read when that generation is told it will not enter the land.",
 "Ex; Lev; Num 1-14; Ps 90; Num 15-36; Deut; Ps 91"),
("The land and the judges","Joshua leads Israel in, and the judges follow. Ruth lives in those days, and her story ends with David’s family line, which Chronicles then takes up from Adam.",
 "Josh; Judg; Ruth; 1Chr 1-9"),
("David on the run","Samuel, Saul and the young David. Psalms are read beside the moments their headings name: Saul’s men at the house, Gath, the cave, Doeg, the Ziphites.",
 """1Sam 1-16; Ps 19,23; 1Sam 17; Ps 8,144; 1Sam 18-19; Ps 59,11; 1Sam 20-21; Ps 34,56; 1Sam 22; Ps 142,57,52;
 1Sam 23; Ps 54,63; 1Sam 24; Ps 7,12,13,22; 1Sam 25; Ps 14,53; 1Sam 26; Ps 17,35,31; 1Sam 27; Ps 10,64,120; 1Sam 28-29; Ps 140,141; 1Sam 30; Ps 25,27,124; 1Sam 31; 1Chr 10"""),
("David the king","Samuel and Chronicles side by side: Jerusalem, the ark, the promise, the wars, Bathsheba and Absalom, with the psalms that belong to each.",
 """2Sam 1-5; 1Chr 11-12; Ps 122,133; 1Chr 13-14; 2Sam 6; 1Chr 15-16; Ps 15,24,68,132,96,105,106; 2Sam 7; 1Chr 17; Ps 2,16,110,101,138;
 2Sam 8; 1Chr 18; Ps 60,108,9; 2Sam 9-10; 1Chr 19; Ps 20,21,33; 2Sam 11-12; 1Chr 20; Ps 51,32,38,6,103; 2Sam 13-15; Ps 3,4,5; 2Sam 16-17; Ps 41,55,61,62,42,43,143,86,28,69,70,26; 2Sam 18-19; Ps 40,39; 2Sam 20-22; Ps 18; 2Sam 23-24; 1Chr 21-22; Ps 30;
 1Chr 23-27; Ps 29,36,58,65,95,100,104,131,139,145; 1Kgs 1; 1Chr 28-29; Ps 37,71"""),
("Solomon and the temple","Kings and Chronicles tell the temple’s building together. The Song and the Proverbs come from Solomon’s strength, Ecclesiastes after his heart has wandered.",
 """1Kgs 2-3; 2Chr 1; Ps 72; 1Kgs 4; Ps 45; Song; Ps 1,127,128; Prov 1-24; 1Kgs 5; 2Chr 2; 1Kgs 6; 2Chr 3; 1Kgs 7; 2Chr 4; 1Kgs 8; 2Chr 5-7;
 Ps 84,99,93,97,98,111-118,134-136; 1Kgs 9; 2Chr 8; 1Kgs 10; 2Chr 9; 1Kgs 11; Eccl; Ps 49,73"""),
("Two kingdoms","Israel and Judah divide, and Kings and Chronicles run in step. Elijah and Elisha answer Ahab’s house. Joel is placed in the days of young Joash.",
 """1Kgs 12; 2Chr 10-11; 1Kgs 13-14; 2Chr 12-13; 1Kgs 15; 2Chr 14-16; 1Kgs 16; 2Chr 17; 1Kgs 17-22; 2Chr 18-20; Ps 82,83; 2Kgs 1-8; 2Chr 21; 2Kgs 9-10; 2Chr 22; 2Kgs 11; 2Chr 23; 2Kgs 12; 2Chr 24; Joel; 2Kgs 13"""),
("The prophets begin to write","Jonah and Amos under Jeroboam, Hosea and Micah as the north collapses, Isaiah in Jerusalem from Uzziah to Ahaz. Then Samaria falls.",
 """2Kgs 14; 2Chr 25; Jonah; 2Chr 26; Amos; Hos 1-3; Isa 1-6; 2Kgs 15; 2Chr 27; Mic 1-2; Hos 4-14; 2Kgs 16; 2Chr 28; Isa 7-12; 2Kgs 17; Ps 50,78,80,81"""),
("Hezekiah and Isaiah","The temple is reopened, Hezekiah’s men copy out more of Solomon’s proverbs, and Assyria comes to the gates. Isaiah’s words of comfort follow.",
 """2Chr 29-31; Prov 25-31; Mic 3-7; Isa 13-35; 2Kgs 18; Isa 36; 2Kgs 19; Isa 37; Ps 46-48,75,76; 2Kgs 20; Isa 38-39; 2Chr 32; Ps 66,67,87; Isa 40-66"""),
("Josiah and the last kings","Manasseh’s darkness, Josiah’s reform, and Jeremiah called while he is young. Nahum, Zephaniah and Habakkuk speak as Assyria falls and Babylon rises.",
 """2Kgs 21; 2Chr 33; Zeph; Jer 1-6; 2Kgs 22; 2Chr 34; Nah; 2Kgs 23; 2Chr 35; Jer 26,7-12,14-20,47-48,25,46,36,45; Hab; Jer 35; Dan 1-2"""),
("Jerusalem falls","Jeremiah speaks inside the city while Ezekiel, already in Babylon, speaks of the same days. The city burns, and Lamentations mourns it.",
 """2Kgs 24; Jer 13,22-24,29,27-28,49-51; Dan 3; Ezek 1-24; Jer 21,34,37-38,32-33,30-31; Ezek 29-31; Jer 39; 2Kgs 25; Jer 52; 2Chr 36; Lam; Ps 74,79,89,88,44; Ezek 25-28; Obad; Jer 40-44; Ezek 32-33"""),
("By the rivers of Babylon","Exile, and promises of a new heart and a new temple. Daniel’s chapters are read in the order of the kings he served.",
 """Ps 137; Ezek 34-39; Ps 102,130; Ezek 40-48; Dan 4; Ps 77,123; Dan 7-8,5,9,6"""),
("The return","Cyrus sends the exiles home. Haggai and Zechariah stir them to build, Esther saves her people, and Ezra and Nehemiah restore the city. Malachi closes the Old Testament.",
 """Ezra 1-2; Ps 126,85,107; Ezra 3; Dan 10-12; Ezra 4; Ps 129; Ezra 5; Hag; Zech 1-8; Ezra 6; Ps 92,94,109,146-150; Zech 9-14; Esth; Ezra 7-10; Neh 1-8; Ps 119; Neh 9-13; Ps 121,125; Mal"""),
("The life of Jesus","The four Gospels woven into one account, from Bethlehem to the empty tomb.",
 """Luke 1; Matt 1; Luke 2; Matt 2-3; Luke 3; John 1; Matt 4; John 2-4; Luke 4; Mark 1; Luke 5; Mark 2; John 5; Mark 3; Luke 6; Matt 5-8; Luke 7; Matt 11-12; Luke 8; Matt 13; Mark 4-5; Matt 9-10; Mark 6; Matt 14; John 6; Matt 15; Mark 7; Matt 16; Mark 8; Luke 9; Matt 17; Mark 9; Matt 18;
 John 7-9; Luke 10-13; John 10; Luke 14-17; John 11; Luke 18; Matt 19; Mark 10; Matt 20; Luke 19; John 12; Mark 11; Matt 21; Luke 20; Mark 12; Matt 22-23; Luke 21; Mark 13; Matt 24-26; Mark 14; Luke 22; John 13-18; Matt 27; Mark 15; Luke 23; John 19; Matt 28; Mark 16; Luke 24; John 20-21"""),
("The church and its letters","Acts tells the journeys, and each letter is read where Paul most likely wrote it. The later letters and Revelation follow.",
 """Acts 1-12; Jas; Acts 13-14; Gal; Acts 15-18; 1Th; 2Th; Acts 19; 1Cor; 2Cor; Rom; Acts 20-28; Col; Phlm; Eph; Phil; 1Tim; Titus; 1Pet; Heb; 2Tim; 2Pet; Jude; 1Jn; 2Jn; 3Jn; Rev"""),
]
CA=[("The Law","The five books of Moses.","Gen;Ex;Lev;Num;Deut"),
("The history of Israel","From Joshua to Nehemiah and Esther.","Josh;Judg;Ruth;1Sam;2Sam;1Kgs;2Kgs;1Chr;2Chr;Ezra;Neh;Esth"),
("Poetry and wisdom","Job, the Psalms and the books of Solomon.","Job;Ps;Prov;Eccl;Song"),
("The major prophets","Isaiah to Daniel.","Isa;Jer;Lam;Ezek;Dan"),
("The minor prophets","The Twelve, from Hosea to Malachi.","Hos;Joel;Amos;Obad;Jonah;Mic;Nah;Hab;Zeph;Hag;Zech;Mal"),
("The Gospels and Acts","The life of Jesus and the first church.","Matt;Mark;Luke;John;Acts"),
("The letters of Paul","Romans to Philemon.","Rom;1Cor;2Cor;Gal;Eph;Phil;Col;1Th;2Th;1Tim;2Tim;Titus;Phlm"),
("The other letters and Revelation","Hebrews to Revelation.","Heb;Jas;1Pet;2Pet;1Jn;2Jn;3Jn;Jude;Rev")]
GO=[("Matthew","Jesus the promised King, the son of David and of Abraham. Five great sermons, beginning on the mountain.","Matt"),
("Mark","The shortest Gospel, and the quickest: what Jesus did, and the road to the cross.","Mark"),
("Luke","An orderly account, from the promise of John’s birth to the road to Emmaus. Lost things are found here.","Luke"),
("John","The Word became flesh. Written so that you may believe, and have life in his name.","John")]
def build(L): return [dict(title=t,note=n,seq=seq(s)) for t,n,s in L]
out=dict(canonical=build(CA),chronological=build(CH),gospels=build(GO))
ok=True
for k,v in out.items():
    seen=[(b,c) for s in v for b,a,z in s['seq'] for c in range(a,z+1)]
    want=[(b+1,c+1) for b,cs in enumerate(S) for c in range(len(cs)) if k!='gospels' or 40<=b+1<=43]
    d=sorted({x for x in seen if seen.count(x)>1}); m=[x for x in want if x not in set(seen)]
    f=lambda L:', '.join(f'{ab[b-1]} {c}' for b,c in L)
    print(k,len(seen),'dup:',f(d),'| missing:',f(m)); ok=ok and not d and not m
    if k!='chronological': assert seen==want
if ok:
    for p in ('src/data/orders.json','ios/QuietTime/QuietTime/Resources/PlanOrders.json'): json.dump(out,open(R+'/'+p,'w'),ensure_ascii=False,separators=(',',':'))
    print('written',[ (s['title'],sum(z-a+1 for _,a,z in s['seq'])) for s in out['chronological']])
