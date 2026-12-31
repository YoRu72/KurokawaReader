# Build the sample book, مقامات الحريري, as an EPUB 3 from the pages of Shamela's copy (book 26585): JSON files of
# {"pages": [{"page_id": 1, "body": "…"}, …]} named batch-*.json, in ./maqamat/ or in the folder given.
#   python3 scripts/build-maqamat-epub.py [folder]
# A maqama ends, and the next begins, in the middle of a page: each is cut out at its own heading. What the source has
# wrong is put right below, by rule where there is one, and the build stops when the book does not come out whole.
import json, glob, os, re, html, zipfile, sys
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'maqamat')
OUT = os.path.join(HERE, '..', 'public', 'samples', 'maqamat-al-hariri.epub')
COVER = os.path.join(HERE, 'maqamat-cover.jpg')
MODIFIED = '2026-12-29T00:00:00Z'   # (before another build is shipped: add the size of the file it replaces to WERE in src/samples.ts, or its readers keep the old text)

CHAPTERS = ['المقدّمة'] + ['المقامة ' + x for x in '''الصنعانية الحلوانية الدينارية الدمياطية الكوفية المراغية البرقعيدية المعرية الإسكندرية الرحبية
الساوية الدمشقية البغدادية المكية الفرضية المغربية القهقرية السنجارية النصيبية الفارقية الرازية الفراتية الشعرية القطيعية الكرجية الرقطاء
الوبرية السمرقندية الواسطية الصورية الرملية الطيبية التفليسية الزبيدية الشيرازية الملطية الصعدية المروية العمانية التبريزية التنيسية النجرانية
البكرية الشتوية الرملية الحلبية الحجرية الحرامية الساسانية البصرية'''.split()] + ['خاتمة']

# ---------- what the source has wrong ----------
# Pages 16 and 17 are a corrupt second copy of a passage of pages 25 and 26, set in the middle of a sentence of another maqama.
STRAY = {16, 17}
# Passages said twice (see once()): the pages they are on, so that a source that changed is noticed.
TWICE = {6, 53, 92, 108, 136, 159, 168, 207, 276, 291, 301, 331, 402, 415, 445, 453, 531, 542}
# Slips of the typist, one on a line: the page, what stands there > what it should be (⏎ is the source's line end). They are put
# right from al-Sharishi's commentary (Shamela 760), which has the whole text; a few that are plain from the copy on Wikisource;
# the year in the printer's notice from the Gregorian one beside it.
# In al-Hariri's own explanations it also has what this copy lost: whole sentences of it stand in square brackets.
SLIPS = '''
4 فيمَةُ المَرْء > قيمَةُ المَرْء
23 وأيداعَ سمْعي > وإيداعَ سمْعي
24 يومَجدّ البينُ > يومَ جدّ البينُ
26 واغْتذدَينا > واغْتذَينا
26 واستوطأن القتاد > واستوطأنا القتاد
26 الحين المحتاج واستَبْطأنا > الحين المجتاح. واستَبْطأنا
26 ولوَطْتُ الى > ولوَيْتُ الى
34 نأَنَ التّغابُنَ > نأمَنَ التّغابُنَ
36 بالنّظَرِالجَليّ > بالنّظَرِ الجَليّ
41 الدَّعَةَالتي > الدَّعَةَ التي
46 الصِّباتِ > الصِّلاتِ
46 فرَقَتْ أساريرُ > برَقَتْ أساريرُ
47 يظَنّى السّرابَ > تظَنّى السّرابَ
49 اللذت، معهم > اللدات. ومعهم
50 المهَدَّبَةِ > المهَذَّبَةِ
51 استَسارَ نقْعَ > استَثارَ نقْعَ
53 أسْكَنْتَ الدّارَ ثانِيَها > وأسْكَنْتَ الدّارَ بانِيَها
56 ولذّآتٍ > ولذّاتٍ
57 والذّئبُ للأيّامِ > والذّنبُ للأيّامِ
59 برَزَللتّعييدِ > برَزَ للتّعييدِ
61 أشْبا ... ليَ أغْلالي > أشْباليَ ... أغْلالي
66 حى قيلَ > حتى قيلَ
68 رَشِقَةُ القدّ > رَشيقَةُ القدّ
69 إلا وُسْعَه. > إلا وُسْعَها.
73 ونبّزني حدْسي > ونبّأني حدْسي
82 لا كفْ ... في وشعري > لا ... كفّي وشعري
87 المَراشي > المَراسي
88 علِ غيرِ سفّاكٍ > على غيرِ سفّاكٍ
88 جدّلَهُ خسياً > جدّلَهُ خاسِياً
91 سفمْتَ > سُمْتَ
93 ولك يلْقَ > ولمْ يلْقَ
95 النّظَرَ أيه المتبصّرونَ > النّظَرَ أيّها المتبصّرونَ
104 من الأحياء مخارت > من الأحياء. فحارت
107 وملي. ومآلي > ومالي. ومآلي
119 حاِرزٍ > حازِرٍ
121 دَرَي كُنْهَ > دَرَى كُنْهَ
127 العُلومِ الُّخَبِ > العُلومِ النُّخَبِ
142 ويُميتُ. م لكَ > ويُميتُ. ما لكَ
163 نهْيِهِ: يا > نهْبِهِ: يا
171 كم يئِسَ > كما يئِسَ
174 والغُلمُ > والغُلامُ
179 وم أُبالي > وما أُبالي
180 حى خرَجْنا > حتى خرَجْنا
183 الزمين و (السمهربة) > الزمن و (السمهرية)
183 أنها منسوبة إلى سمهر > إنها منسوبة إلى سمهر
183 رديئة وكانا > ردينة وكانا
183 العتق وقيل > العنق وقيل
183 أيامنا ومنه > أنامنا ومنه
183 أعماهم وقيل > أنمناهم وقيل
183 وقوله (تكرما > السمع. وقوله (تكرعنا
183 عن الوضوء. > وهو كناية عن الوضوء.
183 فيهما. وقوله (هلمم) > فيهما [ومنه الحديث: صلاة النهار عجماء]. وقوله (هلم)
183 أن يوجد > أن يوحد
184 لإخوانهن هلمّ > لإخوانهم هلمّ
184 وللاصنين هلماً وللجبمع هلموا. والمؤنث الواحدة هلمي وللاثنين هلما وللجمع > وللاثنين هلماً وللجمع هلموا. وللمؤنث الواحدة هلمي وللاثنتين
184 الكني الطفيلية > الكنى الطفيلية
184 والخوان و > الخوان و
184 الجوذات و > الجوذاب و
184 ال فالوذق > الفالوذق
189 ورّيتُ ولا رأيتُ > ورّيتُ ولا راءَيتُ
195 بعيته بغى > بغيته بغى
195 يسدى ويلحم > يسدي ويلحم
197 .. عنه وشب > عنه وشب
197 متفرقاً > متفرغاً
198 وال اغترار > والاغترار
198 ولا تمهل يا إنسان > ولا تهمل يا إنسان
199 لونه وانتفع > لونه وانتقع
201 ولا لذَهَبِهِمْ > لا لذَهَبِهِمْ
206 الأعملِ. والُهَيمِنُ > الأعمالِ. والمُهَيمِنُ
212 مربِّعاً > متربِّعاً
216 حُبّها وطِلابِها ... تلْقَ الهُدى⏎ > حُبّها ... وطِلابِها تلْقَ الهُدى⏎
220 أنّكُم فرْقَدا > أنّكُما فرْقَدا
222 حى إنّ > حتى إنّ
225 بغْدغدَ > بغْدادَ
229 فاسَفْهَمْنا > فاستَفْهَمْنا
230 وأيّ عمَلٍ نائِبُهُ > وأيّ عامِلٍ نائِبُهُ
235 الذُّ به > ألذُّ به
235 أن خيراً > إن خيراً
235 إجودها أن > أجودها أن
235 خبراً الأول > خيراً الأول
235 أن على > إن على
235 يجزي خيراً وإن > يجزى خيراً وإن
235 يجزي شتراً > يجزى شراً
235 خبر الأول على > خير الأول على [أنه اسم كان ويرتفع خير الثاني على ما بيّن في شرح الوجه الأول. وقد يجوز أن يرتفع خير الأول على]
235 ف جزاؤه > فجزاؤه
235 يإن حدث > إن حدث
235 أن كان في > إن كان في
235 يجزي خيراً وعلى > يجزى خيراً وعلى
236 قتلب به > قتل به
236 (وإما الكلمة > وأما الكلمة
236 الضامة، سميت > الضامرة، سميت
236 إنه الضخمة > إنها الضخمة
236 المردد بين > المتردد بين
236 وإنّم لم > وإنّما لم
236 هي الهاء > فهي الهاء
236 بها لأنها > به لأنها
236 به إلا > بها إلا
237 وعملهم في > وعملهما في
237 معنييهم لأن > معنييهما لأن
237 بأنه أكثر > بأنها أكثر
237 سخره عليهم > سخرها عليهم
237 هذا الموطن من > غير هذا الموطن من
237 الإشرة نحو > الإشارة نحو
237 م فزيدت > ما فزيدت
237 أن، فصار > إن، فصار
237 افعل، وتكون > أفعل، وتكون
238 عليه. فاضطُررْتُ > عليْها. فاضطُررْتُ
241 منِ التّعظَ > منِ اتّعظَ
245 لمَما وصلْتَ > لمَا وصلْتَ
255 نُنِمَتْ > نُمْنِمَتْ
260 بجِرابثهِ > بجِرابِهِ
266 النآقَةِ > النّاقَةِ
267 أدوع هذه > أودع هذه
267 فيقالب رق. > فيقال ريق.
267 اقتدي بهم > أقتدي بهم
268 (والثلثة) القطيع من الغم. (والراغبة) الإبل. (والثاغبة) الشاة.⏎ومنه > (والثلة) القطيع من الغنم. (والراغية) الإبل. (والثاغية) الشاء. ومنه
268 إقبال) أي > أقيال) أي
268 أنه ابن > إنه ابن
268 أقواله. وقوله > أقوال. وقوله
268 محاضراً) التدر > محضاراً) التدثر
268 (اقترى كل > (أقتري كل
268 والمراداء الخالية > والمرداء الخالية
268 والحمد له والحولقة > والحمدلة والحولقة
268 والسيحلة والجعلفة > والسبحلة والجعلفة
268 والحمد له حكاية > والحمدلة حكاية
268 والجعفلة حكاية > والجعلفة حكاية
268 يعي المركوبة > يعني المركوبة
268 يوم أطول > يوماً أطول
268 واصطفاك المراهر > واصطفاق المزاهر
268 المقلاة هي > المقلات هي
268 أن دمعة > إن دمعة
268 اسخن الله > أسخن الله
268 أن إقرار > إن إقرار
268 يرز ق > يرزق
268 تطيح إلى > تطمح إلى
268 وظئت على > وطئت على
269 حازم في > خازم في
269 قوله تظل مقاليت النساء يطأنه يقلن ألا يلقى على المرء مبرر وقوله > قوله⏎تظل مقاليت النساء يطأنه ... يقلن ألا يلقى على المرء مئزر⏎وقوله
269 (لا غور > (لأغور
269 التغوبر النزول > التغوير النزول
269 وجمع المصادر > وجميع المصادر
269 وتلقاه لا > وتلقاء لا
269 وبحري) يريد > وبجري) يريد
269 العقل البانئة > العقد الناتئة
269 والبحر العقد الناشئة > والبجر العقد الناتئة
269 أيها) أي > إيها) أي
269 ي أمرني > يأمرني
269 ايهٍ وللمستكف > إيهٍ وللمستكف
269 أيها. وقوله > إيها. وقوله
269 (لامر ما > (لأمر ما
269 الإبرش وكان > الأبرش وكان
269 عمر بن > عمرو بن
269 فمظي بهذا > فحظي بهذا
269 في باحة > ولد في باحة
269 أن البوح > إن البوح
269 أنهما حزيران > إنهما حزيران
269 دربد هذا > دريد هذا
269 النابغة فبت كأني ساورتني ضئيلة من الرقش في أنيابها السم ناقع. وقوله > النابغة⏎فبت كأني ساورتني ضئيلة ... من الرقش في أنيابها السم ناقع⏎وقوله
269 إليه يقال > أشرت إليه يقال
269 المع ولمع > ألمع ولمع
269 ويصي) هذا > ويصئي) هذا
269 تصي صئياً > تصئي صئياً
269 بذل ويقال > يذل ويقال
269 أن أصله > إن أصله
269 للمنقح الجريء > للمتقح الجريء
270 (فالحق بالقارظين) > (فألحق بالقارظين)
270 إليها أحدهما > إليهما أحدهما
270 النمرين قاسط > النمر بن قاسط
270 يرجي إيابه > يرجى إيابه
270 قوله وحتى يؤوب القارظان كلاهما وينشر في القتلى كليب لوائل. وقوله > قوله⏎وحتى يؤوب القارظان كلاهما ... وينشر في القتلى كليب لوائل⏎وقوله
270 يقال إحداهما > يقام إحداهما
270 الحرور يكون > بعضهم الحرور يكون
270 شاب وغابة > غاب وغابة
270 خصاص) هذا > حصاص) هذا
270 أنه الضراط. > إنه الضراط.
270 نئق وأنت > تئق وأنت
270 النئق ينزع > التئق ينزع
270 ووقد يقال > وقد يقال
270 تصغيرها إلا > تصغيره إلا
270 نبعد اللتيا واللتي > بعد اللتيا والتي
270 بعد صغير > بعض صغير
274 ومُسوَرَةَ > ومُساوَرَةَ
275 موعِدُكُكمْ > موعِدُكُمْ
279 الكُؤوسف. > الكُؤوس.
283 اهزّ هِزّةَ > اهتزّ هِزّةَ
283 بيَ غُلٍّ > بينَ غُلٍّ
286 ساطِحِ المِهدِ > ساطِحِ المِهادِ
288 مُلاصِمُهُ > مُلاحِمُهُ
290 أطْلَعَه زُهْراً > أطْلَعَها زُهْراً
290 صَيّورِ أمِهِ > صَيّورِ أمرِهِ
291 نفْسً عنِ > نفْساً عنِ
294 وكمْ فتكْتُ ... وكمْ > وكمْ فتكْ ... تُ وكمْ
295 كلَفَ لنّشْوانِ > كلَفَ النّشْوانِ
295 يوْمً به > يوْماً به
297 فإذا فيه أرائِكُ > فإذا فيها أرائِكُ
297 منقوشَةٌ.⏎وطنافس > منقوشَةٌ. وطنافس
299 والحرومِ > والمَحْرومِ
301 بعلِه. قَنْبَسَ > بعلِها. قَنْبَسَ
313 واستشِفّ > وأستَشِفّ
314 للَجيجِ > للحَجيجِ
316 يُشَبّطُني > يُثَبّطُني
317 ألن نشْهَدُ > ألا نشْهَدُ
323 بمِلئ فيهِ > بمِلْء فيهِ
331 أيُعزِّزُ > أيُعزِّرُ
335 للا قَطْعَ > لا قَطْعَ
353 حَديثَكَ جَدّ بِنا > حَديثَكَ يومَ جَدّ بِنا
355 حتى نعَنّى > حتى تعَنّى
358 سمَخْتَ > شمَخْتَ
360 علي نادٍ > على نادٍ
374 أعطِ إذْ ... ريقاً > أعطِ إبْ ... ريقاً
375 يا أّلَ البَلاغَةِ > يا أهلَ البَلاغَةِ
376 الأرْذانَ > الأرْدانَ
376 كم تتنفّسُ > كما تتنفّسُ
377 إصابته عَين، > أصابته عَين،
377 افلت، فمثله > أفلت، فمثله
378 انفق تقمع، > أنفق تقمع،
378 احبب فروقة، > أحبب فروقة،
378 اعطِ إبريقاً > أعطِ إبريقاً
378 اسكوب، لأن > أسكوب، لأن
378 اس، والكوب > أس، والكوب
380 إشارٍَ. > إشارَةٍ.
386 بِم يَثْنيهِ > بِما يَثْنيهِ
390 الأمالُ. ومَنْ > الآمالُ. ومَنْ
403 عَقيلضةٍ > عَقيلةٍ
416 يُلْحي الحُرَّ > يُلْجي الحُرَّ
418 ثمّ⏎ّقِ > ثمّ فرّقِ
419 يلقي جهداً > يلقى جهداً
419 (اكذب من سجاج) > (أكذب من سجاح)
419 تنبأوت في > تنبأت في
419 وةقطام لكونه > وقطام لكونه
419 فاسحج. وقولها > فأسجح. وقولها
419 (اكذب من أبي > (أكذب من أبي
419 ويدعي للباني > ويدعى للباني
419 أن دفر > أم دفر
419 غيالبة ثم > غالبة ثم
419 البداء كقولك > النداء كقولك
419 البداء إلا > النداء إلا
419 أطوفز ثم > أطوف ثم
420 وإما قوله (احمق > وأما قوله (أحمق
420 فيحترقها. وإما ق ولها > فيجرفها. وأما قولها
420 وإما قولها > وأما قولها
420 (اشأم من > (أشأم من
420 (اجبن من > (أجبن من
420 عني به كل > عنى به كل
420 أنه طائر > إنه طائر
420 أنه الذي يصفر > إنه الذي يصفر
420 بجبن وقت > يجبن وقت
420 أن المراد > إن المراد
420 مدفوق وكقولهم > أي مدفوق وكقولهم
420 (اطبش من > (أطيش من
420 المرغوث ويسمى > البرغوث ويسمى
420 كفء. لصاحبه > كفء لصاحبه
420 أونهما قبيلتان > إنهما قبيلتان
420 بزار وطبقة > نزار وطبقة
420 تلزمته فكان > تلائمه فكان
420 يجيوب البلاد > يجوب البلاد
420 أنهما وصلا > إنهما وصلا
420 قربة الرجل > قرية الرجل
420 استفهمك إلا > أستفهمك إلا
420 نطقع الطريق > نقطع الطريق
421 يحيى ذكره > يحيا ذكره
421 آدم كان > أدم كان
421 فإنه يقال > فإنه يقال [في المثل المضروب لمن يفزع بعدوّه أو يبلى بنظيره: حدأ حدأ وراءك بندقة؛ وكان الأصل حدأة بإثبات الهاء، فرخّم في النداء وقد اختلف في المراد بهما، فقيل: الحدأة هو الطائر المعروف، وبندقة الرامي. وقيل: إنهما قبيلتان من سعد العشيرة، فأغارت حدأة - وكانت تنزل بالكوفة - على بندقة، وكانت تنزل باليمن، فنالت منهم، ثمّ كرت بندقة على حدأة فأنحت عليهم. وروى بعضهم هذا المثل: حدا حدا، غير مهموز، على مثال عصا وقفا، وزعم أنّه اسم القبيلة. وأما قوله (أخطأت استكما الحفرة) فإنّه مثل يضرب لمن يخطئ في مقصده ويضع الشيء في غير موضعه. وأما قوله (طلسم وطرسم) فمعنى طلسم كره وجهه، ومعنى طرسم أطرق. وقوله (اخرنطم وبرطم) أي غضب وقطّب وجهه. وقيل: معنى اخرنطم غضب مع تكبّر. ومعنى برطم غضب مع تعبّس. وأما قوله (همهم وغمغم) أي لم يبيّن الكلام.]
422 مَكينٍو ولِسنٍ > مَكينٍ ولِسنٍ
423 مَكسنٍ > مَكينٍ
423 لحسّنَ قُبْل > لحسّنَ قُبْحَ
443 وم زِلتُ > وما زِلتُ
445 وذِروَتُه كالقُبّةِ. وجلَبُها > وذِروَتُها كالقُبّةِ. وحلَبُها
447 الفِيَمْ > القِيَمْ
449 التّرويجِ > التّزويجِ
449 غَواناً > عَواناً
449 ولا تسَغْشاها > ولا استَغْشاها
453 وتبّآً > وتبّاً
457 سُوَيطينٌ > شُوَيطينٌ
459 وتبيّنَ إرْقالي. وتبيّنَ إرْقالي. > وتبيّنَ إرْقالي.
466 بِماأتى > بِما أتى
466 عشيهُمْ > عيشُهُمْ
467 ناظِير فيلاً > ناظِري فيلاً
469 الى منع سُرّ > الى منْ سُرّ
470 الإيناسف قبلَ > الإيناسُ قبلَ
472 قل: فعلِمْتُ > قال: فعلِمْتُ
472 لعر تحته > لغز تحته
472 يقرأه كتفه > يقرؤه كشفه
472 أليماط اشتملت > ألفاظ اشتملت
472 المقدمة ربما > المقامة ربما
472 التمس تفسيرها > التبس تفسيرها
472 يكسى حيرة الشبهة > ليكفى حيرة الشبهة [وكلفة الفكرة، ووصمة البحث والمسألة، وبالله تعالى الاستعانة والقوة. قوله (عشوت إلى نار) يعني تنوّرتها فقصدتها فإن لم تقصدها قلت: عشوت عنها، كقوله تعالى: ومن يعش عن ذكر الرحمن، أي يعرض. وقوله (وأنا أصرد من عين الحرباء والعنز الجرباء) هذان مثلان يضربان لمن يبلغ منه البرد، وذلك لأنّ الحرباء تدور أبدا مع الشمس وتستقبلها بعينها، ولذلك شبّه ابن الرومي الرّقيب بالحرباء في قوله⏎ما بالها قد حسّنت ورقيبها ... أبدا قبيح، قبّح الرّقباء⏎ما ذاك إلّا أنّها شمس الضّحا ... أبدا يكون رقيبها الحرباء⏎والعنز الجرباء لا تدفأ في الشتاء لقلة شعرها، وذكر بعضهم أن العنز الجرباء تصحيف المثل]
473 الأول وقوله > الأول. وقوله
473 (عشارة تخور > (عشاره تخور
473 وإعشاره تفور) > وأعشاره تفور)
473 لعظميها يقال > لعظمها يقال
473 قوله بعض > قول بعض
473 أن الفواكه في الشتاء شهية ... والتار المقرور > إن الفواكه في الشتاء شهية ... والنار للمقرور
473 الحياد اكفنا > الجياد أكفنا
473 الخساء لما > الخنساء لما
473 (رنص حجرة) > (ربض حجرة)
473 (فاسترعة سمع > (فاسترعى سمع
473 هوة اسم > هو اسم
473 يعشك فادرجي) > بعشك فادرجي)
473 والعشر ما > والعش ما
473 الإنساس) هذا > الإبساس) هذا
473 بؤس الإنسان > يؤنس الإنسان
473 ث م > ثم
473 واصله أن > وأصله أن
473 لبس بها الحلب والإيساس أن تقول لها > يبس بها للحلب والإبساس أن تقول لها بس
473 الابساس البسوس. > الإبساس البسوس.
473 مثوابا) يعني > مثوانا) يعني
473 أنها منسوبة إلى فحل > إنها منسوبة إلى فحل
473 ميرة وكانت > مهرة وكانت
474 جسها إليه. > جنسها إليه.
474 ربالاً) أي > زبالاً) أي
474 (شنشة خزيمة) > (شنشنة أخزمية)
474 حد حاتم > جد حاتم
474 الخزم الطاءي > أخزم الطائي
474 شنشة أعرفها من الخزم > شنشنة أعرفها من أخزم
474 غلفة بن حي > علفة به حين
474 ضر جوني ما نداه ... من يلق آساد الرجال يكم⏎شنشة > ضرجوني بالدم ... من يلق آساد الرجال يكلم⏎شنشنة
474 فقد سها > له فقد سها
474 (الجلوذ) أي > (اجلوذ) أي
474 ومتهة حلاوط. > ومثله اخروط.
474 بمعنى مفعولة > فاعلة بمعنى مفعولة
474 وكقوله تعالى من داعي أي مدموق > أي مرضية وكقوله تعالى من ماء دافق أي مدفوق
474 تقعل على > تقع على
474 بمبالغة مثل دهية > للمبالغة مثل داهية
474 (ورحيا) أي زعجها وأشخصها واحد بها في ترحيل > (ورحلها) أي أزعجها وأشخصها وأجد بها في الرحيل [ومنه الخبر: تخرج عند اقتراب الساعة نار من قعر عدن ترحل الناس. وقوله (فأدلجي وأوّبي وأسئدي) الإدلاج: أن تسير الليل كلّه والاسم منه الدّلجة بفتح الدال والادلاج بالتشديد: أن تسير من آخره والاسم منه الدّلجة، بضم الدال. وقيل فتحها وضمها بمعنى واحد. والتأويب: سير النّهار وحده، والإسئاد: أن تسير ليلا ونهارا. والنّشح: أن تشرب دون الرّيّ. وقوله (ما قدم وما حدث) يقال ذلك لمن تستولي الهموم عليه وتتلاعب به. وتضمّ الدال من حدث في هذا الموضوع وحده، ليوافق لفظها لفظ قدم؛ فإن أفردت حدث عن قدم وجب فتح الدال من حدث. ومثله قولهم: هنأني ومرأني بحذف الألف من أمرأني إذ ذكر مع هنأني فإن أفردته قلت: أمرأني الشيء. وقوله (ذهبنا تحت كلّ كوكب) هذا المثل يضرب لمن تختلف في السفر طرقهم وتتباين سبلهم.]
482 بفرْدَينِ > بُرْدَينِ
483 أفْرَعْتُ إليْها > أسْرَعْتُ إليْها
484 وأوْرِدْ وِرْدَ > وأوْرِدِ الآمِلَ وِرْدَ
486 تجنّي فثنَتْ > تجنّبي فثنَتْ
506 بحُدودِكَ > بجُدودِكَ
513 والاتِحاقِ > والالتِحاقِ
514 وما أنا > وها أنا
514 يقتسر. أما > يقتبس. أما
514 الحجلة. وأما > العجلة. [وأما ذات النّحيين فهي امرأة من تيم الله بن ثعلبة، حضرت سوق عكاظ ومعها نحيا سمن، فاستخلى بها خوّات بن جبير الأنصاري ليبتاعهما منها، ففتح أحدهما وذاقه ودفعه إليها، فأخذته بإحدى يديها، ثم فتح الآخر وذاقه ودفعه إليها، فأمسكته بيدها الأخرى ثم غشيها، وهي لا تقدر على الدّفع عن نفسها لحفظها فم النّحيين وشحّها على السمن. فلما قام عنها قالت له: لا هنأك، فضرب بها المثل فيمن شغل، وهي في هذا المثل مفعولة، لأنها شغلت. وأكثر الأفعال التي على أفعل تأتي من فعل الفاعل.] وأما
514 (افرغ من > (أفرغ من
514 يقرئه فيها حد > يقربه فيها أحد
514 لكيلاً يقرع > لكيلا يقرع
514 دمياً وماتت. > دمها وماتت.
514 يحاطب جملاً > يخاطب جملاً
514 القبل لو > الثقيل أو
514 الدير) وأما > الدبر) وأما
514 (شعلت شعابي حدواي) > (شغلت شعابي جدواي)
514 يحتذى الحافي > يحتذي الحافي
514 يحد والوقع > يجد والوقع
514 ف أما البعير > فأما البعير
514 الكسر لظهره. > الدبر بظهره.
515 اللّحْظُ. رأيتُ بها ما يمْلأ العَينَ قُرّةً. ويُسْلي عنِ الأوطانِ كلّ غَريبٍ. فغلَسْتُ > اللّحْظُ.⏎رأيتُ بها ما يمْلأ العَينَ قُرّةً ... ويُسْلي عنِ الأوطانِ كلّ غَريبِ⏎فغلَسْتُ
528 ساسنُ > ساسانُ
532 أبي العَياء > أبي العَيْناء
533 رَوحِ اللِ > رَوحِ اللهِ
533 الى لنّقْدِ > الى النّقْدِ
535 عليْ: َ. > عليْكَ.
537 عصيَتْ بهِ > عصَبَتْ بهِ
537 فابتَدْتُ > فابتَدَرْتُ
538 وأفسَحُه رُقعَةً > وأفسَحُها رُقعَةً
545 للُجْرِمين > للمُجْرِمين
555 أسَغْفِرُ > أستَغْفِرُ
555 ١٣٩١ > ١٢٩١
555 ف طفيف > فطفيف
'''

def stop(why):
    sys.exit('not built: ' + why)
def bare(s):
    return re.sub('[\u064B-\u0652\u0640]', '', s)

pages = {}
for f in sorted(glob.glob(os.path.join(SRC, 'batch-*.json'))):
    for pg in json.load(open(f, encoding='utf-8'))['pages']:
        pages[int(pg['page_id'])] = pg['body']
if sorted(pages) != list(range(1, 556)):
    stop(f'{len(pages)} pages of 555 in {SRC}')
for pid, was, now in re.findall(r'(\d+) (.*) > (.*)', SLIPS.replace('⏎', '\r')):
    if was not in pages[int(pid)]: stop(f'page {pid}: «{was}» is not there')
    pages = {i: body.replace(was, now) for i, body in pages.items()}   # (a passage said twice has it twice)

def lines_of(body):
    """The page's lines as (kind, text): 'title', 'head', 'verse' or 'prose'. Shamela marks a heading (title) with a span on
    a line of its own; a short line after a blank one, with no full stop, is one it did not mark. A verse is «half ... half»."""
    body = re.sub(r'(^|\r)\s*<span data-type="title"[^>]*>(.*?)</span>\s*(?=\r|$)', r'\1\r@T\2', body, flags=re.S)
    body = re.sub(r'\r\s*\r(?!@T)([^\r.]{3,90})(?=\r)', r'\r@H\1', re.sub(r'<[^>]+>', '', body))
    for line in filter(None, (x.strip() for x in body.split('\r'))):
        yield ({'@T': 'title', '@H': 'head'}[line[:2]], line[2:].strip()) if line[0] == '@' else ('verse' if ' ...' in line else 'prose', line)

def once(line, after):
    """The line without the copy of a passage it says twice, and whether it had one. The copy lacks a letter or more at its
    head and closes the line; between the two stand the lines the next pages begin with (`after`), which are theirs."""
    for k in range(12):
        head = line[k:k + 40]; at = line.find(head, k + 40)   # (a copy is long: 78 letters and more)
        if len(head) < 40 or at < 0: continue
        n = 40
        while at + n < len(line) and line[k + n] == line[at + n]: n += 1
        line = (line[:at] + line[at + n:]).strip(); cut = line.find(after[0])
        if cut > 0 and not ''.join(after).replace(' ', '').startswith(line[cut:].replace(' ', '')): stop('words of no page: ' + line[cut:][:80])
        return line[:cut].strip() if cut > 0 else line, True
    return line, False

# ---------- the book as one run of lines, the pages' cuts joined ----------
ids = [i for i in sorted(pages) if i not in STRAY]
page = {i: list(lines_of(pages[i])) for i in ids}
run, twice = [], set()   # (run: [kind, text])
for at, pid in enumerate(ids):
    for n, (kind, text) in enumerate(page[pid]):
        copied = False
        if kind == 'prose':
            text, copied = once(text, [page[x][0][1] for x in ids[at + 1:at + 8]])
            if copied: twice.add(pid)
        was = run[-1] if run else ['title', '']
        colophon = pid == 555 and n > 0   # (the printer's own words, after the book's end)
        if kind == 'prose' and was[0] == 'verse' and was[1].endswith('...'): was[1] += ' ' + text; continue   # (a verse cut by the page)
        if kind == 'prose' and was[0] == 'verse' and len(text) < 45 and text[-1] not in '.:؟!': kind = 'verse'   # (a poem's last, single half)
        # (Prose goes on over the page's cut, before a passage said twice, and where a line breaks off inside a sentence.)
        if kind == was[0] == 'prose' and not colophon and (n == 0 or copied or was[1][-1] not in '.:؟!'): was[1] += ' ' + text; continue
        run.append(['colophon' if colophon else kind, text])
if twice != TWICE: stop(f'passages said twice on pages {sorted(twice)}, not {sorted(TWICE)}')

# ---------- the chapters ----------
chapters = []   # [title, lines]
for kind, text in run:
    if kind in ('title', 'head') and len(chapters) < len(CHAPTERS) and (not chapters or bare(text) == bare(CHAPTERS[len(chapters)])):
        chapters.append([CHAPTERS[len(chapters)], [] if chapters else [['basmala', text]]])
    else: chapters[-1][1].append([kind, text])
chapters[-1][1].append(['colophon', 'هذه النسخة من نصّ المكتبة الشاملة، مصحّحةً على شرح الشريشي. وما بين معقوفين [ ] في شروح الحريري ساقطٌ منها، منقولٌ من ذلك الشرح.'])
if len(chapters) != len(CHAPTERS): stop(f'{len(chapters)} chapters, the last «{chapters[-1][0]}»')
for title, body in chapters[1:-1]:
    if not re.match(r'\S+ (قال )?الحارث بن همام (قال|عن)|قال الحارث بن همام', bare(body[0][1])): stop(f'«{title}» begins with «{body[0][1][:60]}»')

SAYS = set('قال فقال قلت فقلت قلنا فقلنا قالت فقالت قالوا فقالوا'.split())
AND_SAYS = set('وقال وقلت وقلنا وقالت وقالوا'.split())
THEN = set('فلما ولما فبينما وبينما فبينا وبينا فحين'.split())
LATE = set('ثم اللهم أيها يا أما وأما فأما وبعد وإذا'.split())
def paragraphs(text, notes):
    """The prose, in paragraphs. The source gives a maqama's prose in one piece, cut only by its pages; it is broken here
    where another speaks or the scene changes (an answer stays with its question), and al-Hariri's notes at each word explained."""
    if notes: return re.split(r'(?<![أإ]ما) (?=و?(?:[أإ]ما )?ق ?وله?ا? ?\()|(?<=[.،]) (?=\[?و?أما )', text)
    parts = re.split(r'(?<=[.؟!]) ', text); plain = [bare(c) for c in parts]; first = [c.split(' ')[0].rstrip(':.') for c in plain]
    cuts = [0]
    def has(n): return len(' '.join(parts[cuts[-1]:n]))
    def within(n):
        # («فلمّا التحقْتُ برهْطِهِمْ. وانتظمْتُ في سِمْطِهمْ. قالوا:» is one sentence.)
        for k in range(n - 1, max(cuts[-1], n - 7) - 1, -1):
            if first[k] in SAYS: return False
            if re.match('(حتى )?[فو]?(كلما|لما|حين|إذا) ', plain[k]): return True
    for n in range(1, len(parts)):
        if first[n] in AND_SAYS:
            # («فتبسّمَ ضاحِكاً من قولي. وقال:» — the break goes before what the speaker did.)
            did = next((k for k in range(n - 1, max(cuts[-1], n - 5), -1) if first[k][0] == 'ف' or first[k] == 'ثم'), 0)
            if did and has(did) >= 240: cuts.append(did)
        elif has(n) >= 300 and (first[n] in THEN or re.match(r'ثم \S+( \S+)? وقال:', plain[n]) or first[n] in SAYS and parts[n - 1][-1] != '؟' and not re.search('أصدق القائلين|سبحانه', plain[n])
                                and not (first[n][0] == 'ق' and within(n))): cuts.append(n)
        elif has(n) >= 700 and first[n] in LATE and not SAYS & set(first[n + 1:n + 4]) and not re.match('أما [تي]|وإذا \\S+$', plain[n]): cuts.append(n)
    out = [' '.join(parts[a:b]) for a, b in zip(cuts, cuts[1:] + [len(parts)])]
    return out[:-2] + [' '.join(out[-2:])] if len(out) > 1 and len(out[-1]) < 60 else out   # («ثمّ أنشدَ:» stays with what it closes)

def render(i, title, body):
    out, subs, notes = [f'<h2 id="t{i}">{html.escape(title)}</h2>'], [], False
    for k, (kind, text) in enumerate(body):
        notes = notes or kind in ('title', 'head') or bare(text).startswith('قال الشيخ')   # (the author explains his own words)
        if k and kind == 'prose' and bare(text).startswith('قال الشيخ'): out.append('<hr/>')   # (two maqamas' notes, with no heading in the source)
        if kind == 'verse':
            a, _, b = text.partition(' ... ')
            if k == 0 or body[k - 1][0] != 'verse': out.append('<div class="poem">')
            out.append(f'<p class="verse"><span class="h1">{html.escape(a)}</span> <span class="h2">{html.escape(b)}</span></p>' if b else f'<p class="verse">{html.escape(a)}</p>')
            if k + 1 == len(body) or body[k + 1][0] != 'verse': out.append('</div>')
        elif kind == 'title':
            subs.append((f't{i}-{len(subs) + 1}', text)); out.append(f'<h3 id="{subs[-1][0]}">{html.escape(text)}</h3>')
        elif kind == 'head': out.append(f'<h3>{html.escape(text)}</h3>')   # (not in the contents: a reader's marks go by the number of the entry)
        elif kind == 'prose': out += [f'<p>{html.escape(p)}</p>' for p in paragraphs(text, notes)]
        else:
            if kind == 'colophon' and body[k - 1][0] != 'colophon': out.append('<hr/>')
            out.append(f'<p class="{kind}">{html.escape(text)}</p>')
    return '\n'.join(out), subs

css = """
html { font-family: 'Uthman TN1', 'Noto Naskh Arabic', serif; direction: rtl; }
body { margin: 1em; line-height: 1.9; }
h2 { text-align: center; font-size: 1.5em; margin: 1.2em 0 .8em; }
h3 { text-align: center; font-size: 1.15em; margin: 1.4em 0 .6em; }
p { margin: 0 0 .7em; text-align: justify; }
p.basmala { text-align: center; font-size: 1.4em; margin: 0 0 1em; }
p.colophon { font-size: .85em; }
.poem { margin: .9em auto; max-width: 34em; }
.verse { display: flex; gap: 0 2em; justify-content: space-between; margin: .15em 0; text-indent: 0; text-align: start; }
.verse span { flex: 1; }
.verse .h2 { text-align: end; }
hr { width: 30%; margin: 1.6em auto; border: 0; border-top: 1px solid; opacity: .3; }
"""

z = zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED)
def put(name, data, **kw):
    # (The same bytes at every build: no clock in the archive.)
    z.writestr(zipfile.ZipInfo(name, (2026, 12, 29, 0, 0, 0)), data, compresslevel=9, **{'compress_type': zipfile.ZIP_DEFLATED, **kw})
put('mimetype', 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
put('META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
put('OEBPS/style.css', css)
put('OEBPS/cover.jpg', open(COVER, 'rb').read())

manifest = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', '<item id="css" href="style.css" media-type="text/css"/>',
            '<item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>']
spine, nav = [], []
for i, (title, body) in enumerate(chapters):
    name = f'ch{i:02d}.xhtml'; text, subs = render(i, title, body)
    put('OEBPS/' + name, f'''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ar" xml:lang="ar" dir="rtl">
<head><meta charset="utf-8"/><title>{html.escape(title)}</title><link rel="stylesheet" href="style.css"/></head>
<body>
<section epub:type="chapter">
{text}
</section>
</body></html>''')
    manifest.append(f'<item id="c{i}" href="{name}" media-type="application/xhtml+xml"/>')
    spine.append(f'<itemref idref="c{i}"/>')
    sub_nav = ''.join(f'<li><a href="{name}#{a}">{html.escape(s)}</a></li>' for a, s in subs)
    nav.append(f'<li><a href="{name}#t{i}">{html.escape(title)}</a>{f"<ol>{sub_nav}</ol>" if subs else ""}</li>')

put('OEBPS/nav.xhtml', f'''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ar" xml:lang="ar" dir="rtl"><head><title>الفهرس</title></head>
<body><nav epub:type="toc" id="toc"><h1>الفهرس</h1><ol>{''.join(nav)}</ol></nav></body></html>''')
put('OEBPS/content.opf', f'''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ar" dir="rtl">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">urn:kurokawa:shamela:26585</dc:identifier>
<dc:title>مقامات الحريري</dc:title>
<dc:creator>أبو محمد القاسم بن علي الحريري البصري (ت ٥١٦هـ)</dc:creator>
<dc:language>ar</dc:language>
<dc:source>https://shamela.ws/book/26585</dc:source>
<dc:description>مقامات الحريري الخمسون كاملةً مع المقدّمة والخاتمة، نصُّ المكتبة الشاملة (الكتاب رقم ٢٦٥٨٥) مصحّحًا على شرح الشريشي. العمل في الملك العام.</dc:description>
<dc:rights>النصّ في الملك العام (المؤلّف توفّي سنة ٥١٦هـ).</dc:rights>
<meta property="dcterms:modified">{MODIFIED}</meta>
</metadata>
<manifest>{''.join(manifest)}</manifest>
<spine page-progression-direction="rtl">{''.join(spine)}</spine>
</package>''')
z.close()
print(os.path.normpath(OUT), os.path.getsize(OUT) // 1024, 'KB,', len(chapters), 'chapters')
