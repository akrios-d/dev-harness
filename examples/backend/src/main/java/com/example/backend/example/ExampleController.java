package com.example.backend.example;

import com.example.contracts.example.Example;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ExampleController {

    private final ExampleService service;

    ExampleController(ExampleService service) {
        this.service = service;
    }

    @GetMapping("/examples/{id}")
    ResponseEntity<Example> get(@PathVariable String id) {
        return service.find(id).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.notFound().build());
    }
}
