package com.example.backend.example.web;

import com.example.backend.example.IExamples;
import com.example.backend.example.web.dto.Example;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ExampleController {

    private final IExamples examples;

    ExampleController(IExamples examples) {
        this.examples = examples;
    }

    @GetMapping("/examples/{id}")
    ResponseEntity<Example> get(@PathVariable String id) {
        return examples.find(id).map(ExampleMapper::toDto).map(ResponseEntity::ok)
            .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
