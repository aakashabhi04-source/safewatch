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
        assertTrue(correct.toDouble() / n > 0.84)
        assertTrue(agree.toDouble() / n > 0.995)
    }
}
