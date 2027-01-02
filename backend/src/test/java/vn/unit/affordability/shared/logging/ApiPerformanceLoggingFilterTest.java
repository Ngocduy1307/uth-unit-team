package vn.unit.affordability.shared.logging;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ApiPerformanceLoggingFilterTest {

    private Logger logger;
    private ListAppender<ILoggingEvent> listAppender;

    @BeforeEach
    void setUp() {
        logger = (Logger) LoggerFactory.getLogger(ApiPerformanceLoggingFilter.class);
        listAppender = new ListAppender<>();
        listAppender.start();
        logger.addAppender(listAppender);
    }

    @AfterEach
    void tearDown() {
        logger.detachAppender(listAppender);
    }

    @Test
    @DisplayName("KAN-461: Logs structured API metrics without leaking PII or tokens, and warns on slow requests")
    void shouldLogMetricsWithoutPiiAndWarnOnSlowRequests() throws Exception {
        ApiPerformanceLoggingFilter fastFilter = new ApiPerformanceLoggingFilter(1000L);

        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/dossiers/dos-999/submit");
        request.setQueryString("customerName=NguyenVanAn&idNumber=079123456789&amount=50000000");
        request.addHeader("Authorization", "Bearer super-secret-jwt-token-value");
        request.addHeader("X-Shadow-Mode", "true");
        request.setContent("{\"customerName\":\"Nguyen Van An\",\"phone\":\"0901234567\"}".getBytes(StandardCharsets.UTF_8));

        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

        fastFilter.doFilter(request, response, chain);

        assertEquals(1, listAppender.list.size());
        ILoggingEvent fastEvent = listAppender.list.get(0);
        String msg = fastEvent.getFormattedMessage();
        assertEquals(Level.INFO, fastEvent.getLevel());
        assertTrue(msg.contains("API_PERF"));
        assertTrue(msg.contains("method=POST"));
        assertTrue(msg.contains("uri=/api/v1/dossiers/dos-999/submit"));
        assertTrue(msg.contains("status=200"));
        assertTrue(msg.contains("shadowMode=true"));
        assertTrue(msg.contains("dossierId=dos-999"));
        assertFalse(msg.contains("NguyenVanAn"));
        assertFalse(msg.contains("079123456789"));
        assertFalse(msg.contains("50000000"));
        assertFalse(msg.contains("0901234567"));
        assertFalse(msg.contains("super-secret-jwt-token-value"));

        ApiPerformanceLoggingFilter slowFilter = new ApiPerformanceLoggingFilter(0L);
        MockHttpServletRequest slowReq = new MockHttpServletRequest("GET", "/api/v1/cases/dos-888/report");
        MockHttpServletResponse slowRes = new MockHttpServletResponse();
        slowFilter.doFilter(slowReq, slowRes, (req, res) -> ((MockHttpServletResponse) res).setStatus(200));

        ILoggingEvent slowEvent = listAppender.list.get(1);
        assertEquals(Level.WARN, slowEvent.getLevel());
        assertTrue(slowEvent.getFormattedMessage().contains("API_PERF_SLOW"));
        assertTrue(slowEvent.getFormattedMessage().contains("dossierId=dos-888"));
    }
}
