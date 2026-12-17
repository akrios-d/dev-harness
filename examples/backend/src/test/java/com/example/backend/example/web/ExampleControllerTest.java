package com.example.backend.example.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

@SpringBootTest
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension.class)
class ExampleControllerTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    MeterRegistry registry;

    @Test
    void propagatesTraceAndCorrelationWithoutLoggingRequestData(CapturedOutput output) throws Exception {
        String traceId = "0123456789abcdef0123456789abcdef";
        String correlationId = "d1daae8b-8065-411c-bcc5-aed446db886c";
        double before = registry.get("example.lookups").tag("outcome", "found").counter().count();
        mvc.perform(get("/examples/1")
                .header("traceparent", "00-" + traceId + "-0123456789abcdef-01")
                .header("X-Correlation-ID", correlationId)
                .header("Authorization", "Bearer synthetic-secret")
                .queryParam("nif", "987654321"))
            .andExpect(status().isOk())
            .andExpect(result -> assertThat(result.getResponse().getHeader("X-Correlation-ID")).isEqualTo(correlationId));
        assertThat(registry.get("example.lookups").tag("module", "example").tag("outcome", "found").counter().count())
            .isEqualTo(before + 1);
        assertThat(output.getOut()).contains("\"traceId\":\"" + traceId + "\"", "\"spanId\":",
            "\"correlationId\":\"" + correlationId + "\"", "\"message\":\"http_request_completed\"")
            .doesNotContain("synthetic-secret", "987654321");
    }

    @Test
    @Tag("example/read-an-example/existing-id")
    void shouldReturnExampleWhenIdExists() throws Exception {
        mvc.perform(get("/examples/1"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.id").value("1"))
            .andExpect(jsonPath("$.name").value("First example"));
    }

    @Test
    @Tag("example/read-an-example/unknown-id")
    void shouldReturn404WhenIdIsUnknown() throws Exception {
        mvc.perform(get("/examples/unknown")).andExpect(status().isNotFound());
    }
}
