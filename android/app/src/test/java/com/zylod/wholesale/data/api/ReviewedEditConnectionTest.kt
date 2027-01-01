package com.zylod.wholesale.data.api

import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Collections
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import okhttp3.ResponseBody
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.POST

class ReviewedEditConnectionTest {
    interface LocalRecord {
        @GET("record") suspend fun read(): Response<ResponseBody>
        @POST("record") suspend fun confirm(): Response<ResponseBody>
    }

    // Android's JVM test compiler exposes java.net, not the desktop-only jdk.httpserver module.
    // Keep the read socket alive: a server closing every GET would make this assertion meaningless.
    @Test fun previewAndEditDoNotShareIdleSocketAndLostReplyNeverResubmits() = runBlocking {
        val writes = AtomicInteger()
        val observed = Collections.synchronizedList(mutableListOf<Pair<String,Int>>())
        val accepted = Collections.synchronizedList(mutableListOf<Socket>())
        val server = ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))
        val acceptor = thread(isDaemon=true) {
            while (!server.isClosed) {
                val socket = runCatching { server.accept() }.getOrNull() ?: break
                accepted.add(socket)
                thread(isDaemon=true) {
                    runCatching { socket.use { conn ->
                        val reader = conn.getInputStream().bufferedReader(Charsets.US_ASCII)
                        val out = conn.getOutputStream()
                        while (!conn.isClosed) {
                            val first = reader.readLine() ?: break
                            if (first.isBlank()) continue
                            var header = reader.readLine()
                            while (header != null && header.isNotEmpty()) header = reader.readLine()
                            val method = first.substringBefore(' ')
                            observed.add(method to conn.port)
                            if (method == "POST") { writes.incrementAndGet(); break } // consumed, deliberately no acknowledgment
                            val body = "disposable record".toByteArray()
                            out.write(("HTTP/1.1 200 OK\r\nContent-Length: "+body.size+"\r\nConnection: keep-alive\r\n\r\n").toByteArray(Charsets.US_ASCII));out.write(body);out.flush()
                        }
                    } }
                }
            }
        }
        try {
            val api = isolatedEditWire("http://127.0.0.1:"+server.localPort,"synthetic-session"){true}.create(LocalRecord::class.java)
            assertEquals("disposable record",api.read().body()!!.use{it.string()})
            assertTrue(runCatching{api.confirm()}.isFailure)
            assertEquals("disposable record",api.read().body()!!.use{it.string()})
            assertEquals(1,writes.get())
            assertEquals(listOf("GET","POST","GET"),observed.map{it.first})
            assertNotEquals(observed[0].second,observed[1].second)
            assertEquals(observed[0].second,observed[2].second)
        } finally {
            server.close();acceptor.join(1000)
            synchronized(accepted){accepted.forEach{runCatching{it.close()}}}
        }
    }
}
