package com.zylod.wholesale.ui.categories

import com.zylod.wholesale.data.api.CategoryDto
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class CategoryDirectoryModelsTest {
    private val json = Json { ignoreUnknownKeys = true }
    @Test fun everyReturnedChildAndGrandchildIsReachableInServerOrder() {
        val children = (1..6).map { i -> CategoryDto("child-$i", "Child $i", "child-$i",
            children = if (i == 5) listOf(CategoryDto("grandchild", "Grandchild", "grandchild")) else emptyList()) }
        val roots = listOf(CategoryDto("root", "Root", "root", children = children),
            CategoryDto("other", "Other", "other"))
        val entries = directoryCategories(roots)
        assertEquals(listOf("root", "child-1", "child-2", "child-3", "child-4", "child-5", "grandchild", "child-6", "other"),
            entries.map { it.category.id })
        assertEquals(listOf(0, 1, 1, 1, 1, 1, 2, 1, 0), entries.map { it.depth })
    }

    @Test fun unknownOmittedCountsAreNotInventedAsZero() {
        // Same uneven tree shape returned by GET /api/categories.
        val root = json.decodeFromString<CategoryDto>(
            """{"id":"root","name":"Root","slug":"root","productCount":0,"supplierCount":1,"children":[{"id":"child","name":"Child","slug":"child","productCount":2,"children":[{"id":"grandchild","name":"Grandchild","slug":"grandchild"}]}]}""",
        )
        assertEquals("0 direct products · 1 direct supplier", directoryCountText(root))
        assertEquals("2 direct products", directoryCountText(root.children.single()))
        val grandchild = root.children.single().children.single()
        assertNull(grandchild.productCount)
        assertNull(grandchild.supplierCount)
        assertNull(directoryCountText(grandchild))
        assertNull(directoryCountText(grandchild.copy(productCount = -1)))
    }

    @Test fun cacheIsBoundToTheActualEndpointAndNotTheLegacyGlobalKey() {
        val main = directoryCacheKey("https://zylod.com")
        assertEquals(main, directoryCacheKey("https://zylod.com/"))
        assertNotEquals(main, directoryCacheKey("https://other.example"))
        assertNotEquals(main, directoryCacheKey("http://zylod.com"))
        assertNotEquals(main, directoryCacheKey("https://zylod.com/tenant"))
        assertNotEquals("native_categories_cache", main)
    }

    @Test fun duplicateIdentityAndInvalidRowsDoNotProduceAmbiguousNavigation() {
        val first = CategoryDto("same", "First", "first")
        val duplicate = CategoryDto("same", "Second", "second")
        assertEquals(listOf(first), directoryCategories(listOf(first, duplicate, CategoryDto("", "Invalid"))).map { it.category })
        assertTrue(directoryCategories(emptyList()).isEmpty())
    }
}
