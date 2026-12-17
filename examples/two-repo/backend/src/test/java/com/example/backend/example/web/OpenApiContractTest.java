package com.example.backend.example.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

/** Lexical contract check: the declared OpenAPI path/status codes and required fields match runtime behavior. */
@SpringBootTest
@AutoConfigureMockMvc
class OpenApiContractTest {
    @Autowired
    MockMvc mvc;

    @Test
    @Tag("example/read-an-example/existing-id")
    void okResponseMatchesTheDeclaredExampleSchema() throws Exception {
        var spec = Files.readString(Path.of("openapi", "example.yaml"));
        assertThat(spec).contains("/examples/{id}", "'200'", "'404'", "required: [id]");
        mvc.perform(get("/examples/1"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.id").isString())
            .andExpect(jsonPath("$.name").isString());
    }

    @Test
    @Tag("example/read-an-example/unknown-id")
    void undeclaredStatusesAreNotReturned() throws Exception {
        mvc.perform(get("/examples/unknown")).andExpect(status().isNotFound());
    }
}
