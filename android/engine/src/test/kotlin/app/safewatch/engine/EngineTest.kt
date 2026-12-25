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
