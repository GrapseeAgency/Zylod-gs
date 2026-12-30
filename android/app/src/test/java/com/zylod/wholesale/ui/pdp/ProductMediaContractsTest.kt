package com.zylod.wholesale.ui.pdp

import org.junit.Assert.*
import org.junit.Test

class ProductMediaContractsTest {
    @Test fun actualPublicReferencesAndDirectFilesRemainDistinct() {
        val base="http://10.0.2.2:3000"
        assertEquals(base+"/uploads/videos/a.mp4",productMediaUrl("/uploads/videos/a.mp4",base))
        assertEquals("https://example.invalid/media.webm",productMediaUrl("https://example.invalid/media.webm",base))
        assertNull(productMediaUrl(null,base))
        assertNull(productMediaUrl("not-media",base))
        assertNull(productMediaUrl("/uploads/videos/a.mp4",""))
        assertTrue(directProductVideo("https://example.invalid/demo.MP4?token=synthetic"))
        assertTrue(directProductVideo(base+"/clip.webm"))
        assertFalse(directProductVideo("https://example.invalid/watch?v=media.mp4"))
        assertFalse(directProductVideo("invalid source"))
    }
}
