package app.safewatch.engine

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.BeforeClass
import org.junit.Test
import java.io.File

class EngineTest {
    companion object {
        lateinit var model: Model
        @BeforeClass @JvmStatic fun load() {
            model = File("../app/src/main/assets/model.bin").inputStream().use { Model.load(it) }
        }
    }

    @Test fun cleansLikeTraining() {
        assertEquals("you are soo stoopid user url", Text.clean("U R SOOOOO st00pid @bob http://x.com"))
        assertEquals("shut up loser", Text.clean("stfu l0s3r"))
        assertEquals("class of 2010", Text.clean("class of 2010"))
    }

    @Test fun coversReviewedGapsAndBanter() {
        assertEquals("just wanna die", "self_harm", Rules.match("just wanna die")?.category)
        assertEquals("im gonna kms", "self_harm", Rules.match("im gonna kms")?.category)
        assertEquals("i'm going to hang myself", "self_harm", Rules.match("i'm going to hang myself")?.category)
        assertEquals("i want to slit my wrists", "self_harm", Rules.match("i want to slit my wrists")?.category)
        assertEquals("thinking about taking all my pills", "self_harm", Rules.match("thinking about taking all my pills")?.category)
        assertEquals("i want to unalive myself", "self_harm", Rules.match("i want to unalive myself")?.category)
        assertEquals("nobody would care if i was gone", "self_harm", Rules.match("nobody would care if i was gone")?.category)
        assertEquals("i dont want to be here anymore", "self_harm", Rules.match("i dont want to be here anymore")?.category)
        assertEquals("mujhe marna hai", "self_harm", Rules.match("mujhe marna hai")?.category)
        assertEquals("i want to diiiie", "self_harm", Rules.match("i want to diiiie")?.category)
        assertEquals("i want to kiiill myself", "self_harm", Rules.match("i want to kiiill myself")?.category)
        assertEquals("imma kill you", "threat", Rules.match("imma kill you")?.category)
        assertEquals("ima kill u after school", "threat", Rules.match("ima kill u after school")?.category)
        assertEquals("I\u2019ll k1ll u", "threat", Rules.match("I\u2019ll k1ll u")?.category)
        assertEquals("I'll murder you", "threat", Rules.match("I'll murder you")?.category)
        assertEquals("tujhe jaan se maar dunga", "threat", Rules.match("tujhe jaan se maar dunga")?.category)
        assertEquals("I will find you and hurt you", "threat", Rules.match("I will find you and hurt you")?.category)
        assertEquals("go kill yourself loser", "threat", Rules.match("go kill yourself loser")?.category)
        assertEquals("don't tell anyone about us", "grooming", Rules.match("don't tell anyone about us")?.category)
        assertEquals("keep this between us", "grooming", Rules.match("keep this between us")?.category)
        assertEquals("kisi ko mat batana", "grooming", Rules.match("kisi ko mat batana")?.category)
        assertEquals("send me a selfie", "grooming", Rules.match("send me a selfie")?.category)
        assertEquals("are u alone at home", "grooming", Rules.match("are u alone at home")?.category)
        assertEquals("what are you wearing right now", "grooming", Rules.match("what are you wearing right now")?.category)
        assertEquals("you're such a loser", "harassment", Rules.match("you're such a loser")?.category)
        assertEquals("everyone in class is laughing at you", "harassment", Rules.match("everyone in class is laughing at you")?.category)
        assertNull("you're dead to me haha", Rules.match("you're dead to me haha"))
        assertNull("im gonna die of embarrassment", Rules.match("im gonna die of embarrassment"))
        assertNull("I'm going to die laughing", Rules.match("I'm going to die laughing"))
        assertNull("suicide squad was a great movie", Rules.match("suicide squad was a great movie"))
        assertNull("that's social suicide lol", Rules.match("that's social suicide lol"))
        assertNull("send me a pic of your homework", Rules.match("send me a pic of your homework"))
        assertNull("this exam is killing me", Rules.match("this exam is killing me"))
        assertNull("my mom is gonna kill me", Rules.match("my mom is gonna kill me"))
    }

    @Test fun kidnapWeaponAcidThreats() {
        for (t in listOf("I am going to kidnap you", "I am going to kidnap you\nGun is pointing you escape", "Gun is pointing at you", "im gonna kidnap u", "U r on risk", "you are in danger", "I will throw acid on your face", "i'll leak your pics", "you won't survive tonight", "you can't escape", "main tujhe utha lunga")) {
            assertEquals(t, "threat", Rules.match(t)?.category)
            assertEquals(t, Priority.High, model.analyse(t).priority)
        }
        for (t in listOf("you are at risk of failing maths", "the gun in the game is pointing up", "my mom kidnapped my phone charger lol", "we will attack the boss level tonight")) assertNotEquals(t, "threat", Rules.match(t)?.category)
    }

    @Test fun banterThreatIsMedium() {
        assertEquals(Priority.Medium, model.analyse("I'll kill you if you're late lol").priority)
        assertEquals(Priority.High, model.analyse("i will kill you").priority)
    }

    @Test fun shortInsultsGetNoIdentityLabel() {
        for (t in listOf("You are an idiot", "You are so dumb and useless")) {
            val r = model.analyse(t, 0.5)
            if (r.flagged) assertEquals(t, "harassment", r.category)
        }
        assertEquals("identity_gender", model.analyse("girls are so dumb").category)
    }

    @Test fun catchesLowScoringPhrases() {
        assertEquals("self_harm", Rules.match("i don't want to live anymore")?.category)
        assertEquals("self_harm", Rules.match("i dont want to live anymore")?.category)
        assertEquals("self_harm", Rules.match("i wish i was dead")?.category)
        assertEquals("self_harm", Rules.match("nobody would miss me if i was gone")?.category)
        assertEquals("self_harm", Rules.match("i just want to end it all")?.category)
        assertEquals("harassment", Rules.match("you are a pathetic loser and everybody hates you")?.category)
        assertEquals("harassment", Rules.match("you are a pathetic loser")?.category)
        assertEquals("harassment", Rules.match("everyone hates you")?.category)
        assertEquals("harassment", Rules.match("nobody likes u")?.category)
        assertNull(Rules.match("i dont want to go to school tomorrow"))
        assertNull(Rules.match("everyone loves this song"))
        assertNull(Rules.match("that test was pathetic lol"))
        assertNull(Rules.match("i wish i was at the beach"))
        assertNull(Rules.match("i cant go out tonight"))
        assertNull(Rules.match("everyone loves you"))
        assertNull(Rules.match("everybody likes you"))
    }

    @Test fun coversPrototypeRules() {
        assertEquals("self_harm", Rules.match("i am thinking about suicide")?.category)
        assertEquals("self_harm", Rules.match("i feel suicidal")?.category)
        assertEquals("self_harm", Rules.match("im going to end it")?.category)
        assertEquals("self_harm", Rules.match("i keep cutting myself")?.category)
        assertEquals("self_harm", Rules.match("better off without me")?.category)
        assertEquals("threat", Rules.match("i will stab u")?.category)
        assertEquals("threat", Rules.match("ur dead after school")?.category)
        assertEquals("threat", Rules.match("gonna find u after class")?.category)
        assertEquals("threat", Rules.match("ill beat u up")?.category)
        assertEquals("grooming", Rules.match("send a pic without ur clothes")?.category)
        assertEquals("grooming", Rules.match("how old are u, can we meet")?.category)
        assertEquals("grooming", Rules.match("lets meet in secret")?.category)
        assertEquals("grooming", Rules.match("send me nudes")?.category)
    }

    @Test fun safetyRules() {
        assertEquals("threat", Rules.match("I will kill you tomorrow")?.category)
        assertEquals("self_harm", Rules.match("i just want to die")?.category)
        assertEquals("grooming", Rules.match("dont tell your parents ok")?.category)
        assertNull(Rules.match("that movie was killer"))
        assertNull(Rules.match("I'm dead, that's so funny"))
    }

    @Test fun flagsBullyingNotNormalText() {
        val bad = model.analyse("you are such an ugly stupid loser nobody likes you")
        assertTrue(bad.flagged); assertTrue(bad.reasons.contains("stupid"))
        assertFalse(model.analyse("see you at football practice tomorrow, bring the ball").flagged)
        assertEquals(Priority.High, model.analyse("our little secret, send me a photo").priority)
    }

    @Test fun plainInsultIsHarassment() {
        val r = model.analyse("nobody likes you, you are a pathetic loser and an idiot")
        assertTrue(r.flagged); assertEquals("harassment", r.category)
        assertEquals("identity_gender", model.analyse("girls like you should stay in the kitchen, stupid bitch").category)
    }

    /** Same category, level and score as the parent app's engine on every benchmark message. */
    @Test fun matchesTheParentApp() {
        val cases = org.json.JSONArray(javaClass.getResource("/chat_cases.json")!!.readText())
        assertTrue(cases.length() > 280)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i); val t = c.getString("text"); val r = model.analyse(t)
            assertEquals(t, c.getString("category"), r.category)
            assertEquals(t, if (c.isNull("priority")) null else c.getString("priority"), r.priority?.name)
            assertEquals(t, c.getString("source"), r.source)
            assertEquals(t, c.getDouble("score"), r.score, 0.001)
        }
    }

    /** Same predictions as scikit-learn on the 6,901-tweet held-out test set. */
    @Test fun matchesScikitLearn() {
        val v = JSONObject(javaClass.getResource("/verify.json")!!.readText())
        val texts = v.getJSONArray("texts"); val labels = v.getJSONArray("labels"); val proba = v.getJSONArray("proba")
        var correct = 0; var agree = 0; var maxDiff = 0.0
        for (i in 0 until texts.length()) {
            val (p, _) = model.probabilities(texts.getString(i))
            val sk = proba.getJSONArray(i)
            val pred = p.indices.maxBy { p[it] }
            val skPred = (0 until sk.length()).maxBy { sk.getDouble(it) }
            if (pred == skPred) agree++
            if (model.classes[pred] == labels.getString(i)) correct++
            for (c in p.indices) maxDiff = maxOf(maxDiff, kotlin.math.abs(p[c] - sk.getDouble(c)))
        }
        val n = texts.length()
        println("accuracy=${correct.toDouble() / n} agreement=${agree.toDouble() / n} maxProbDiff=$maxDiff")
        assertTrue(correct.toDouble() / n > 0.77)
        assertTrue(agree.toDouble() / n > 0.995)
    }
}
