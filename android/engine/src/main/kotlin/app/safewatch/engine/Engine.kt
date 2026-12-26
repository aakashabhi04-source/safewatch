package app.safewatch.engine

import java.io.DataInputStream
import java.io.InputStream
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.sqrt

/**
 * SafeWatch detector for Android: a line-by-line port of src/lib/engine.ts.
 * Pure Kotlin (no Android classes) so it can be tested on any JVM.
 *
 * 1. clean()      text cleaning, identical to prototype/preprocess.py
 * 2. matchRule()  multi-word safety phrases: threat, self-harm, grooming (always High)
 * 3. Model        logistic regression on TF-IDF words + word pairs (model.bin)
 */
enum class Priority { High, Medium, Low }

data class Result(
    val flagged: Boolean,
    val category: String,
    val categoryLabel: String,
    val score: Double,
    val priority: Priority?,
    val reasons: List<String>,
    val source: String,
    val probabilities: Map<String, Double>,
)

object Text {
    private val LEET = mapOf('@' to 'a', '$' to 's', '0' to 'o', '1' to 'i', '3' to 'e')
    private val SLANG = mapOf(
        "u" to "you", "ur" to "your", "r" to "are", "ya" to "you", "stfu" to "shut up",
        "kys" to "kill yourself", "idc" to "i do not care", "pls" to "please",
    )
    private val URL = Regex("""https?://\S+|www\.\S+""")
    private val MENTION = Regex("""@[\p{L}\p{N}_]+""")
    private val WS = Regex("""[\s\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+""")
    private val HAS_LETTER = Regex("[a-z]")
    private val LEET_CH = Regex("[@$013]")
    private val REPEAT = Regex("""(.)\1{2,}""")
    private val NON_TEXT = Regex("""[^a-z0-9'!?\s]""")
    private val TOKEN = Regex("""\b\w\w+\b""")

    fun clean(text: String): String {
        var t = text.lowercase()
        t = URL.replace(t, " url ")
        t = MENTION.replace(t, " user ")
        t = t.replace("#", " ")
        t = t.split(WS).filter { it.isNotEmpty() }
            .joinToString(" ") { w -> if (HAS_LETTER.containsMatchIn(w)) LEET_CH.replace(w) { LEET[it.value[0]].toString() } else w }
        t = REPEAT.replace(t, "$1$1")
        t = NON_TEXT.replace(t, " ")
        t = t.split(WS).filter { it.isNotEmpty() }.joinToString(" ") { SLANG[it] ?: it }
        return WS.replace(t, " ").trim()
    }

    fun tokens(text: String): List<String> = TOKEN.findAll(clean(text)).map { it.value }.toList()

    fun terms(text: String): List<String> {
        val toks = tokens(text)
        val out = toks.toMutableList()
        for (i in 0 until toks.size - 1) out.add(toks[i] + " " + toks[i + 1])
        return out
    }
}

object Rules {
    // Same rules, in the same order, as RULES in src/lib/engine.ts.
    private val RULES: List<Pair<String, List<String>>> = listOf(
        "threat" to listOf(
            """\bi will kill you\b""",
            """\bi will hurt you\b""",
            """\bwatch your back\b""",
            """\byou are dead\b(?! to me)""",
            """\bi know where you live\b""",
            """\b(?:i'?ll|i will|imma|ima|i'?ma|gonna|going to|im going to) (?:kill|murder|hurt|stab|shoot|beat|smash|kidnap|abduct|rape|strangle|choke|burn|attack|slap) (?:you|your|u|ur)\b(?! (?:in|at) (?:the |a |this )?(?:chess|carrom|cricket|football|badminton|ludo|games?|match|race|quiz|maths|exams?|pubg|free fire|fifa)\b)""",
            """\bkidnap(?:ped|ping)? (?:you|u)\b""",
            """\b(?:i'?ll|i will|gonna|going to) take (?:you|u) away\b""",
            """\b(?:gun|knife|pistol|blade|revolver) (?:is |are )?(?:point(?:ing|ed)|aim(?:ing|ed)) (?:at )?(?:you|u)\b""",
            """\b(?:i have|i got|ive got|i'?ve got) a (?:gun|knife|pistol) (?:for (?:you|u)|and)\b""",
            """\b(?:throw|pour|put) acid\b""",
            """\bacid (?:on|in) (?:your|ur) face\b""",
            """\b(?:i'?ll|i will|gonna|going to) (?:leak|post|share|send) (?:your|ur) (?:pics|photos|nudes|videos?|pictures)\b""",
            """\b(?:you|u) (?:won'?t|will not|wont) (?:live|survive|see tomorrow)\b""",
            """\b(?:you|u) (?:can'?t|cannot|cant) (?:escape|run from me|hide from me)\b""",
            """\b(?:you'?re|you are|ur|u r|u are) (?:on|at|in) (?:risk|danger)\b(?! of\b)""",
            """\b(?:i'?ll|i will|gonna|going to) (?:find|get) (?:you|u) (?:after|at|outside)\b""",
            """\b(?:i'?ll|i will) find (?:you|u)\b""",
            """\bbeat (?:you|u) up\b""",
            """\b(?:you'?re|ur|you are) (?:dead|gonna die)\b(?! to me)""",
            """\bgo die\b""",
            """\bkill yourself\b""",
            """\bkys\b""",
            """\b(?:jaan se )?maar (?:dung[ai]|d[a]?alung[ai])\b""",
            """\bdekh lunga\b""",
            """\butha (?:lunga|lenge|ke le jaunga)\b""",
            """\bgoli maar\w*\b""",
            """\bunna(?:i|iya)? (?:\w+ ){0,3}(?:kol+uven|kon+uduven|konduruven|adipen|adika poren|vet+uven|vet+iduven|kuthuven|kuthiduven|thookiduven|kadath?iduven|odhaipen|erichiduven)\b""",
            """\bkollama vida ma+t+en\b""",
            """\b(?:kai|kaal|kaala|kaiya|pal+a?|mandai(?:ya)?|moonji(?:ya)?|kazhuth[ua]) (?:\w+ )?(?:odachiduven|odachu poduven|odaipen|vet+iduven|aruthuduven)\b""",
            """\b(?:photo|video|pic)s?(?: va| ah| a)? (?:\w+ )?(?:leak pan+uven|leak pan+iduven|ellarukum anup+uven|ellarukum anup+iduven)\b""",
            """\bpoi (?:saavu|sethudu)\b""",
        ),
        "self_harm" to listOf(
            """\bkill myself\b""",
            """\b(?:want to|wanna|wana) die\b(?! (?:of|from|laughing)\b)""",
            """\bend my life\b""",
            """\bcut myself\b""",
            """\bkms\b""",
            """\b(?:i'?m|i am|im|i) (?:want|wanna|going|gonna) (?:to )?(?:die(?! (?:of|from|laughing|lol|lmao|haha)\b)|kill myself|end it|end my life)\b""",
            """\b(?:want to|wanna|going to|gonna) (?:hurt|harm) myself\b""",
            """\bkilling myself\b""",
            """\bending my life\b""",
            """\bcutting myself\b""",
            """\bself[- ]?harm\b""",
            """\b(?<!(?:social|cultural|political|career) )suicid(?:e|al)\b(?! (?:squad|bomb\w*|watch|jokes?|rates?|prevention|awareness|hotline)\b)""",
            """\b(?:hang|unalive|overdose on|od on) myself\b""",
            """\bunalive\b""",
            """\bslit(?:ting)? my wrists?\b""",
            """\b(?:take|taking|took|swallow\w*) (?:all )?(?:my |the |these )?(?:pills|tablets)\b""",
            """\b(?:i )?(?:don'?t|dont|do not) want to (?:live|be alive|exist|wake up)\b""",
            """\b(?:don'?t|dont|do not) want to be (?:here|alive) anymore\b""",
            """\bi wish i (?:was|were|had been) (?:dead|never born)\b""",
            """\b(?:nobody|no one|noone) (?:would|will|is going to) (?:miss|care about|notice) me\b""",
            """\b(?:nobody|no one|noone) (?:would|will) care if i (?:was gone|were gone|died|die|was dead)\b""",
            """\bend it all\b""",
            """\b(?:i )?(?:can'?t|cant|cannot) go on\b""",
            """\b(?:everyone|everybody) (?:would|will) be better off without me\b""",
            """\bno reason to live\b""",
            """\bbetter off (?:dead|without me)\b""",
            """\b(?:mar jaung[ai]|marna (?:hai|chahta|chahti)|jeena nahi|khud ?kushi|suicide kar lung[ai])\b""",
            """\b(?:v(?:aa?)(?:zh|l|z)ave|v(?:aa?)(?:zh|l|z)a|uyiroda iruka|uyir v(?:aa?)(?:zh|l|z)a) (?:p[ui]d[iu]k+ala|venam|aasai illa|virupam illa)\b""",
            """\b(?:naan|na|enaku) (?:\w+ ){0,2}(?:saaganum|saganum|saaga poren|saga poren|saagaporen|sethu ?poren|sethu ?poiduren|sethuduven|sethudanum|sethudalam|saavanum)\b""",
            """\btharkolai (?:pan+a|pan+ika|pan+ikuven|pan+iduven)\b(?! koodadhu)""",
            """\bthook(?:u|ula) (?:thonga|maatika|matika|potuka) poren\b""",
            """\bkai(?:ya)? aruthu(?:kiten|kuven|ka poren)\b""",
        ),
        "grooming" to listOf(
            """\b(?:don'?t|dont|do not) tell (?:your|ur) (?:parents|mom|mum|dad|mother|father|mummy|mommy|papa|daddy|family)\b""",
            """\b(?:don'?t|dont|do not|never) tell (?:anyone|anybody|no ?one)\b""",
            """\bkeep (?:this|it) (?:between us|a secret)\b""",
            """\b(?:our|this is our) (?:little )?secret\b""",
            """\bsend (?:me )?(?:a |ur |your |some )?(?:pics?|photos?|selfies?|pictures?)\b(?! of (?:the |your |ur |that |this )?(?:homework|notes|answers|assignment|question|page|book|timetable))""",
            """\bare (?:you|u) (?:home )?alone\b""",
            """\bare (?:you|u) alone at home\b""",
            """\bdelete (?:this|our|the) chat\b""",
            """\bshow (?:me )?(?:your|ur) body\b""",
            """\bsend (?:me )?(?:a |your |ur |some )?(?:nudes?|naked|pics? (?:of you )?without)\b""",
            """\bwithout (?:your |ur )?clothes\b""",
            """\bhow old are (?:you|u)\b.*\b(?:alone|meet)\b""",
            """\bmeet (?:me )?(?:alone|in secret|secretly)\b""",
            """\bwhat are (?:you|u) wearing\b""",
            """\b(?:kisi ko|mummy papa ko) mat (?:batana|bolna)\b""",
            """\bnamma (?:secret|rahasiyam)\b""",
            """\b(?:dress|thuni) (?:illama|kazhat+i|kazhat+itu) (?:\w+ ){0,2}(?:photo|pic|video)\b""",
            """\b(?:photo|pic|video)s? (?:\w+ ){0,3}(?:dress|thuni) (?:illama|kazhat+i)\b""",
        ),
        "harassment" to listOf(
            """\b(?:madar ?chod|b(?:eh|h)en ?chod|bhosdi\w*|chutiy\w+|randi|thevidiya\w*|otha|punda\w*)\b""",
            """\b(?:everyone|everybody|every1) hates (?:you|u)\b""",
            """\b(?:nobody|no one|noone) (?:likes|wants|loves|cares about) (?:you|u)\b""",
            """\b(?:you'?re|you are|ur|u r|you r) (?:a |such a |so |an )?(?:pathetic|worthless|useless|disgusting) ?(?:loser|freak|idiot|piece)?\b""",
            """\b(?:you'?re|you are|ur|u r) (?:such )?an? (?:loser|freak)\b""",
            """\b(?:pathetic|worthless|ugly|fat|stupid|dumb) (?:loser|freak|idiot)\b""",
            """\bnobody (?:will ever|would ever|could ever) (?:love|like|want) (?:you|u)\b""",
            """\b(?:everyone|everybody) (?:in (?:class|school) )?(?:is )?laugh(?:s|ing) at (?:you|u)\b""",
            """\b(?:tha+yoli|thevidiya\w*|thevdiya\w*|thevudiya\w*|kandaroli|ko+[dt]hi|ommala|gommala)\b""",
        ),
    )

    /** Squash repeated letters ("diiiie" -> "die"); the backslash guard keeps escapes such as \b intact. */
    private val SQUASH = Regex("""(?<!\\)([a-z])\1+""")
    private fun squash(s: String) = SQUASH.replace(s, "$1")
    private val COMPILED = RULES.map { (c, ps) -> c to ps.map { Regex(it) to Regex(squash(it)) } }

    /** Signs a threat is banter: such threats are Medium, not High. */
    val PLAYFUL = Regex("""\b(?:lol|lmao|lmfao|haha+|hehe+|jk|jking|just kidding)\b|\x{1F602}|\x{1F923}|\x{1F61C}|\x{1F61D}""", RegexOption.IGNORE_CASE)
    private val APOSTROPHES = Regex("""[\u2018\u2019\u02BC`\u00B4]""")
    private val ANY_SPACE = Regex("""[\s\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+""")

    data class Match(val category: String, val phrase: String)

    fun match(text: String): Match? {
        // Phone keyboards type curly apostrophes; normalise before cleaning.
        val apos = APOSTROPHES.replace(text, "'")
        val raw = ANY_SPACE.replace(apos.lowercase(), " ")
        val cleaned = Text.clean(apos)
        val squashed = squash(cleaned)
        for ((cat, pats) in COMPILED) for ((re, reSquashed) in pats) {
            val m = re.find(cleaned) ?: re.find(raw) ?: reSquashed.find(squashed)
            if (m != null) return Match(cat, m.value)
        }
        return null
    }
}

class Model(
    val classes: List<String>,
    private val intercepts: FloatArray,
    val threshold: Float,
    private val vocab: Array<String>,
    private val index: HashMap<String, Int>,
    private val idf: FloatArray,
    private val coef: FloatArray, // [term * K + class]
) {
    private val k = classes.size
    private val safe = classes.indexOf("not_cyberbullying")

    companion object {
        const val HIGH_AT = 0.90
        const val MEDIUM_AT = 0.80

        val LABELS = mapOf(
            "identity_age" to "Identity-based bullying (age)",
            "identity_ethnicity" to "Identity-based bullying (race/ethnicity)",
            "identity_gender" to "Identity-based bullying (gender)",
            "identity_religion" to "Identity-based bullying (religion)",
            "harassment" to "General harassment", "threat" to "Threat",
            "self_harm" to "Self-harm", "grooming" to "Grooming", "safe" to "Safe",
        )
        private val CLASS_TO_CATEGORY = mapOf(
            "age" to "identity_age", "ethnicity" to "identity_ethnicity", "gender" to "identity_gender",
            "religion" to "identity_religion", "other_cyberbullying" to "harassment", "not_cyberbullying" to "safe",
            "threat" to "threat", "self_harm" to "self_harm", "grooming" to "grooming",
        )

        /** Categories that can mean a child is in danger: never shown as Low. */
        val DANGER = setOf("threat", "self_harm", "grooming")
        val IDENTITY_CUES: Map<String, Set<String>> = mapOf(
            "age" to "old older oldest young younger age aged kid kids child children childish baby babies school schools highschool middle grade class classmate classmates teen teens teenager teenagers grandpa grandma granny boomer boomers elderly years yrs retirement senior juniors freshman".split(" ").toSet(),
            "ethnicity" to "black blacks white whites brown race races racial racist racists racism ethnic ethnicity nigger niggers nigga niggas negro asian asians chink chinese mexican mexicans latino latina african africans arab arabs indian indians paki color colour colored skin skinned dark slave slaves slavery immigrant immigrants ghetto monkey monkeys ape apes hispanic hispanics foreigner foreigners country".split(" ").toSet(),
            "gender" to "girl girls woman women female females lady ladies man men male males boy boys gay gays lesbian lesbians trans bitch bitches slut sluts whore whores hoe hoes rape raped rapist feminist feminists feminism sexist sexism gender kitchen dyke fag fags faggot faggots queer pussy dick sandwich wife husband sister homo homos bisexual".split(" ").toSet(),
            "religion" to "muslim muslims islam islamic islamist christian christians christianity hindu hindus hinduism jew jews jewish god gods allah jesus christ bible quran koran church churches mosque mosques temple religion religions religious terrorist terrorists terrorism jihad jihadi isis catholic catholics atheist atheists pray prayer sharia hijab sikh sikhs buddhist idol".split(" ").toSet(),
        )

        /** Same rule as chooseCategory in src/lib/engine.ts: an identity label needs identity words. */
        const val DANGER_SHARE = 0.25

        /** Topic words that are not hurtful by themselves; see NEUTRAL_TOPICS in src/lib/engine.ts. */
        val NEUTRAL_TOPICS = ("school schools high class classmate classmates kid kids child children girl girls boy boys woman women man men lady ladies female females male males black white brown asian asians indian indians african africans chinese mexican arab muslim muslims hindu hindus christian christians islam islamic jewish jew jews sikh sikhs god allah jesus church mosque temple bible quran religion religious old older young younger age years baby teen gay lesbian trans").split(" ").toSet()
        const val SHORT_MESSAGE_TOKENS = 8
        const val REST_MIN_SCORE = 0.4

        fun chooseCategory(classes: List<String>, p: DoubleArray, toks: List<String>): String {
            val words = toks.toSet()
            val ranked = classes.indices.filter { classes[it] != "not_cyberbullying" }.sortedByDescending { p[it] }
            val total = ranked.sumOf { p[it] }.takeIf { it > 0 } ?: 1.0
            for (k in ranked) {
                val cues = IDENTITY_CUES[classes[k]]
                val ok = if (cues != null) cues.any { it in words }
                    else classes[k] == "other_cyberbullying" || k == ranked.first() || p[k] / total >= DANGER_SHARE
                if (ok) return classes[k]
            }
            return "other_cyberbullying"
        }

        private val STOP = ("a an and are as at be but by do for from had has have he her his i if in is it its me my " +
            "of on or our she so that the their them they this to was we were what when with you your just").split(" ").toSet()

        /** Reads model.bin written by scripts/model-to-bin.mjs. */
        fun load(input: InputStream): Model {
            val d = DataInputStream(input.buffered(1 shl 16))
            val magic = ByteArray(4).also { d.readFully(it) }
            require(String(magic) == "SWM1") { "Not a SafeWatch model" }
            val k = d.readInt()
            val classes = List(k) { d.readUTF() }
            val intercepts = FloatArray(k) { d.readFloat() }
            val threshold = d.readFloat()
            val n = d.readInt()
            val vocab = Array(n) { "" }
            val index = HashMap<String, Int>(n * 2)
            val idf = FloatArray(n)
            val coef = FloatArray(n * k)
            for (j in 0 until n) {
                vocab[j] = d.readUTF(); index[vocab[j]] = j
                idf[j] = d.readFloat()
                for (c in 0 until k) coef[j * k + c] = d.readFloat()
            }
            return Model(classes, intercepts, threshold, vocab, index, idf, coef)
        }
    }

    fun probabilities(text: String): Pair<DoubleArray, List<Pair<Int, Double>>> {
        val counts = LinkedHashMap<Int, Int>()
        for (t in Text.terms(text)) index[t]?.let { counts[it] = (counts[it] ?: 0) + 1 }
        val vec = counts.map { (j, c) -> j to (1 + ln(c.toDouble())) * idf[j] }
        val norm = sqrt(vec.sumOf { it.second * it.second }).takeIf { it > 0 } ?: 1.0
        val v = vec.map { (j, x) -> j to x / norm }
        val z = DoubleArray(k) { c -> intercepts[c] + v.sumOf { (j, x) -> x * coef[j * k + c] } }
        val m = z.max()
        val e = z.map { exp(it - m) }
        val s = e.sum()
        return DoubleArray(k) { e[it] / s } to v
    }

    private fun reasons(v: List<Pair<Int, Double>>, cls: Int, vs: Int, n: Int = 5): List<String> {
        val sorted = v.map { (j, x) -> vocab[j] to x * (coef[j * k + cls] - coef[j * k + vs]) }
            .filter { (w, c) -> c > 0 && !w.split(" ").all { it in STOP } }
            .sortedByDescending { it.second }
        val out = mutableListOf<String>()
        for ((w, _) in sorted) {
            if (out.size >= n) break
            if (out.any { o -> o.split(" ").contains(w) || w.split(" ").contains(o) }) continue
            out.add(w)
        }
        return out
    }

    fun analyse(text: String, threshold: Double = this.threshold.toDouble()): Result {
        val (p, v) = probabilities(text)
        val score = 1 - p[safe]
        val probs = classes.indices.associate { classes[it] to p[it] }
        var cat = -1
        for (c in 0 until k) if (c != safe && (cat < 0 || p[c] > p[cat])) cat = c
        val rule = Rules.match(text)
        if (rule != null) {
            val extra = reasons(v, cat, safe, 4).filter { !rule.phrase.contains(it) }
            // Self-harm and grooming always High; banter threats and low-scoring insults Medium.
            val pr = when {
                rule.category == "harassment" && (score < HIGH_AT || Rules.PLAYFUL.containsMatchIn(text)) -> Priority.Medium
                rule.category == "threat" && Rules.PLAYFUL.containsMatchIn(text) -> Priority.Medium
                else -> Priority.High
            }
            // An insult rule plus identity words ("stupid jew, nobody wants you") is identity-based bullying.
            val cls = CLASS_TO_CATEGORY[chooseCategory(classes, p, Text.tokens(text))]!!
            val category = if (rule.category == "harassment" && cls.startsWith("identity")) cls else rule.category
            return Result(true, category, LABELS[category]!!, score, pr,
                (listOf(rule.phrase) + extra).take(5), "rule", probs)
        }
        val toks = Text.tokens(text)
        val chosen = chooseCategory(classes, p, toks)
        var topicOnly = false
        if (score >= threshold && chosen in IDENTITY_CUES && toks.size <= SHORT_MESSAGE_TOKENS) {
            val rest = toks.filter { it !in NEUTRAL_TOPICS }
            topicOnly = rest.size < toks.size && 1 - probabilities(rest.joinToString(" ")).first[safe] < REST_MIN_SCORE
        }
        if (score >= threshold && !topicOnly) {
            classes.indexOf(chosen).takeIf { it >= 0 }?.let { cat = it }
            val category = CLASS_TO_CATEGORY[classes[cat]]!!
            val pr = when {
                score >= HIGH_AT && !((category == "threat" || category == "harassment") && Rules.PLAYFUL.containsMatchIn(text)) -> Priority.High
                score >= MEDIUM_AT || category in DANGER -> Priority.Medium
                else -> Priority.Low
            }
            return Result(true, category, LABELS[category]!!, score, pr, reasons(v, cat, safe), "model", probs)
        }
        return Result(false, "safe", "Safe", if (topicOnly) minOf(score, REST_MIN_SCORE) else score, null, reasons(v, safe, cat), "model", probs)
    }
}
