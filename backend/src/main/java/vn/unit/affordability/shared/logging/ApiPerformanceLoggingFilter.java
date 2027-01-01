package vn.unit.affordability.shared.logging;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Component
public class ApiPerformanceLoggingFilter extends OncePerRequestFilter {

    private static final Pattern DOSSIER_ID_PATTERN =
            Pattern.compile("^/api/v1/(?:dossiers|cases)/([^/]+)(?:/.*)?$");

    private final long slowThresholdMs;

    public ApiPerformanceLoggingFilter(
            @Value("${app.performance-log.slow-threshold-ms:1000}") long slowThresholdMs) {
        this.slowThresholdMs = slowThresholdMs;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String uri = request.getRequestURI();
        return uri == null || !uri.startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        long startNanos = System.nanoTime();
        try {
            filterChain.doFilter(request, response);
        } finally {
            long elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNanos);
            String uri = request.getRequestURI();
            String method = request.getMethod();
            int status = response.getStatus();
            boolean shadowMode = "true".equalsIgnoreCase(request.getHeader("X-Shadow-Mode"));
            String dossierId = extractDossierId(uri);

            if (elapsedMs >= slowThresholdMs) {
                log.warn("API_PERF_SLOW method={} uri={} status={} elapsedMs={} shadowMode={} dossierId={}",
                        method, uri, status, elapsedMs, shadowMode, dossierId);
            } else {
                log.info("API_PERF method={} uri={} status={} elapsedMs={} shadowMode={} dossierId={}",
                        method, uri, status, elapsedMs, shadowMode, dossierId);
            }
        }
    }

    static String extractDossierId(String uri) {
        if (uri == null) {
            return "-";
        }
        Matcher matcher = DOSSIER_ID_PATTERN.matcher(uri);
        return matcher.matches() ? matcher.group(1) : "-";
    }
}
