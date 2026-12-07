package com.example.backend.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import jakarta.servlet.ServletException;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class CorrelationFilterTest {
    @Test
    void replacesUnsafeIdsAndRestoresContextEvenOnFailure() throws Exception {
        var request = new MockHttpServletRequest("GET", "/examples/1");
        request.addHeader("X-Correlation-ID", "123456789\r\nsynthetic-secret");
        var response = new MockHttpServletResponse();
        MDC.put("correlationId", "outer-context");
        try {
            assertThatThrownBy(() -> new CorrelationFilter().doFilter(request, response, (req, res) -> {
                assertThat(MDC.get("correlationId")).matches("[0-9a-f-]{36}");
                throw new ServletException("synthetic-failure");
            })).isInstanceOf(ServletException.class);
            assertThat(response.getHeader("X-Correlation-ID")).matches("[0-9a-f-]{36}");
            assertThat(MDC.get("correlationId")).isEqualTo("outer-context");
        } finally {
            MDC.remove("correlationId");
        }
        var next = new MockHttpServletResponse();
        new CorrelationFilter().doFilter(new MockHttpServletRequest("GET", "/examples/1"), next, (req, res) -> {});
        assertThat(MDC.get("correlationId")).isNull();
        assertThat(next.getHeader("X-Correlation-ID")).isNotEqualTo(response.getHeader("X-Correlation-ID"));
    }
}
