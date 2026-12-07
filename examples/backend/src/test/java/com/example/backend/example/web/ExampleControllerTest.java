package com.example.backend.example.web;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class ExampleControllerTest {

    @Autowired
    MockMvc mvc;

    @Test
    @Tag("US-EXAMPLE/AC-01")
    void shouldReturnExampleWhenIdExists() throws Exception {
        mvc.perform(get("/examples/1"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.id").value("1"))
            .andExpect(jsonPath("$.name").value("First example"));
    }

    @Test
    @Tag("US-EXAMPLE/AC-02")
    void shouldReturn404WhenIdIsUnknown() throws Exception {
        mvc.perform(get("/examples/unknown")).andExpect(status().isNotFound());
    }
}
