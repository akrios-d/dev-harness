package com.example.backend.observability;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class ManagementEndpointsTest {
    @Value("${local.management.port}")
    int managementPort;

    @Value("${local.server.port}")
    int applicationPort;

    @Test
    void exposesProbesInfoAndMetricsOnSeparateManagementListenerOnly() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            for (String endpoint : new String[] { "health", "health/readiness", "health/liveness", "info", "metrics" }) {
                var response = client.send(HttpRequest.newBuilder(
                    URI.create("http://127.0.0.1:" + managementPort + "/actuator/" + endpoint)).build(),
                    HttpResponse.BodyHandlers.ofString());
                assertThat(response.statusCode()).isEqualTo(200);
                assertThat(response.body()).contains(endpoint.startsWith("health")
                    ? "\"status\":\"UP\"" : endpoint.equals("info") ? "\"name\":\"example-backend\"" : "\"names\":");
            }
            for (int port : new int[] { managementPort, applicationPort }) {
                var response = client.send(HttpRequest.newBuilder(
                    URI.create("http://127.0.0.1:" + port + "/actuator/env")).build(),
                    HttpResponse.BodyHandlers.discarding());
                assertThat(response.statusCode()).isEqualTo(404);
            }
            var response = client.send(HttpRequest.newBuilder(
                URI.create("http://127.0.0.1:" + applicationPort + "/actuator/metrics")).build(),
                HttpResponse.BodyHandlers.discarding());
            assertThat(response.statusCode()).isEqualTo(404);
        }
    }
}
