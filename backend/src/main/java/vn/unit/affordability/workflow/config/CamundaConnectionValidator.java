package vn.unit.affordability.workflow.config;

import io.camunda.client.CamundaClient;
import io.camunda.client.api.response.Topology;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

@Component
@ConditionalOnProperty(name = "camunda.connection.validator.enabled", havingValue = "true", matchIfMissing = true)
public class CamundaConnectionValidator implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(
            CamundaConnectionValidator.class);
    private static final String SEPARATOR = "=".repeat(58);

    private final CamundaClient client;
    private final ValidatorProperties properties;

    private final AtomicReference<Boolean> connected = new AtomicReference<>(false);
    private final AtomicReference<Topology> lastTopology = new AtomicReference<>(null);
    private final AtomicReference<String> lastError = new AtomicReference<>(null);
    private final AtomicReference<Integer> lastAttempts = new AtomicReference<>(0);

    public CamundaConnectionValidator(CamundaClient client, ValidatorProperties properties) {
        this.client = client;
        this.properties = properties;
    }

    @Override
    public void run(String... args) {
        log.info("\n{}\n- CHECK CONNECTION TO CAMUNDA ZEEBE GATEWAY\n{}",
                SEPARATOR, SEPARATOR);

        Exception lastException = null;

        int retryAttempts = properties.getRetryAttempts();
        for (int attempt = 1; attempt <= retryAttempts; attempt++) {
            try {
                log.info("Attempt {}/{} to connect to Camunda Zeebe Gateway...",
                        attempt, retryAttempts);

                Topology topology = client.newTopologyRequest()
                        .send()
                        .get(Duration.ofSeconds(10).toMillis(),
                                TimeUnit.MILLISECONDS);

                log.info("""

                        [SUCCESS] Successfully connected to Camunda Zeebe Gateway

                        - Gateway Version : {}
                        - Cluster Size    : {}
                        - Partitions      : {}
                        - Replication     : {}

                        {}
                        """,
                        topology.getGatewayVersion(),
                        topology.getClusterSize(),
                        topology.getPartitionsCount(),
                        topology.getReplicationFactor(),
                        SEPARATOR);

                connected.set(true);
                lastTopology.set(topology);
                lastError.set(null);
                lastAttempts.set(attempt);

                return;

            } catch (Exception e) {
                lastException = e;
                log.warn("Attempt {}/{} failed: {}",
                        attempt, retryAttempts, e.getMessage());

                connected.set(false);
                lastTopology.set(null);
                lastError.set(e.getMessage());
                lastAttempts.set(attempt);

                if (attempt < retryAttempts) {
                    try {
                        Thread.sleep(properties.getRetryDelayMs());
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        log.error(
                                "Thread is interrupted while retrying Camunda connection", ie);
                        throw new IllegalStateException(
                                "Camunda connection interrupted: " + ie.getMessage(), ie);
                    }
                }
            }
        }

        log.error("""

                [ERROR] Cannot connect to Camunda Zeebe Gateway after {} attempts
                - Reason: {}
                {}
                [WARNING] Backend will continue starting without Camunda.
                {}
                """,
                retryAttempts,
                lastException != null ? lastException.getMessage() : "Unknown error",
                SEPARATOR,
                SEPARATOR);
    }

    public boolean isConnected() {
        return connected.get();
    }

    public Topology getLastTopology() {
        return lastTopology.get();
    }

    public String getLastError() {
        return lastError.get();
    }

    public int getLastAttempts() {
        return lastAttempts.get();
    }
}
