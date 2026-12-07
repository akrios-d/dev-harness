package com.example.backend.example.web;

import com.example.backend.example.ExampleEntry;
import com.example.backend.example.web.dto.Example;

/** Domain to generated HTTP DTO. The domain never depends on generated types. */
final class ExampleMapper {

    private ExampleMapper() {}

    static Example toDto(ExampleEntry entry) {
        return new Example(entry.id()).name(entry.name());
    }
}
