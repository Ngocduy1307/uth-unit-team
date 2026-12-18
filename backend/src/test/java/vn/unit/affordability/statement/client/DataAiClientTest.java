package vn.unit.affordability.statement.client;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ExternalServiceUnavailableException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DataAiClientTest {

    private DataAiClient createClient(String baseUrl) {
        return new DataAiClient(
                baseUrl,
                "local-dev-internal-token-hkdn-2026-secret",
                "backend-2026-01",
                "local-dev-assertion-signing-key-hkdn-2026-32bytes",
                "spring-boot-backend",
                "data-ai",
                2,
                5
        );
    }

    @Test
    @DisplayName("Maps 404 Case not found to readable ResourceNotFoundException")
    void shouldTranslate404ToResourceNotFound() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/api/v1/cases/missing-case/transactions", exchange -> {
            byte[] body = "{\"detail\":\"Case not found\"}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(404, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        server.start();
        try {
            DataAiClient client = createClient("http://localhost:" + server.getAddress().getPort());
            ResourceNotFoundException ex = assertThrows(ResourceNotFoundException.class,
                    () -> client.fetchCaseTransactions("missing-case", "maker01", "MAKER", "DEMO-BANK"));
            assertTrue(ex.getMessage().contains("DATA_AI case not found"));
            assertTrue(ex.getMessage().contains("missing-case"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    @DisplayName("Maps non-404 HTTP error to BusinessValidationException with extracted detail")
    void shouldTranslateHttpErrorToBusinessValidation() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/api/v1/cases/c1/transactions", exchange -> {
            byte[] body = "{\"detail\":\"Invalid internal service token\"}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(401, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        server.start();
        try {
            DataAiClient client = createClient("http://localhost:" + server.getAddress().getPort());
            BusinessValidationException ex = assertThrows(BusinessValidationException.class,
                    () -> client.fetchCaseTransactions("c1", "maker01", "MAKER", "DEMO-BANK"));
            assertTrue(ex.getMessage().contains("HTTP 401"));
            assertTrue(ex.getMessage().contains("Invalid internal service token"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    @DisplayName("Maps connection failure to ExternalServiceUnavailableException")
    void shouldTranslateConnectionFailureToUnavailable() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        int closedPort = server.getAddress().getPort();
        server.stop(0);

        DataAiClient client = createClient("http://localhost:" + closedPort);
        ExternalServiceUnavailableException ex = assertThrows(ExternalServiceUnavailableException.class,
                () -> client.fetchCaseTransactions("c1", "maker01", "MAKER", "DEMO-BANK"));
        assertTrue(ex.getMessage().contains("DATA_AI service is unavailable"));
    }

    @Test
    @DisplayName("Returns transaction items on HTTP 200")
    void shouldFetchTransactionsSuccessfully() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/api/v1/cases/c1/transactions", exchange -> {
            byte[] body = "[{\"id\":\"tx-1\",\"transaction_date\":\"2026-11-05\",\"description\":\"LUONG\",\"amount_vnd\":25000000,\"direction\":\"CREDIT\",\"category\":\"salary\",\"source_row\":1}]"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        server.start();
        try {
            DataAiClient client = createClient("http://localhost:" + server.getAddress().getPort());
            List<DataAiTransactionItem> items = client.fetchCaseTransactions("c1", "maker01", "MAKER", "DEMO-BANK");
            assertEquals(1, items.size());
            assertEquals("tx-1", items.get(0).getId());
        } finally {
            server.stop(0);
        }
    }
}
