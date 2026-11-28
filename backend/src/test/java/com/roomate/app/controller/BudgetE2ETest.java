package com.roomate.app.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.roomate.app.dto.BudgetSettingsDto;
import com.roomate.app.dto.CreateBudgetEntryRequest;
import com.roomate.app.dto.UpdateCategoryRequest;
import com.roomate.app.repository.budget.BudgetEntryRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import jakarta.servlet.http.Cookie;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Budget tables live in the single primary datasource; no Redis or second database is involved. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class BudgetE2ETest {

    private static final String EMAIL = "budget-e2e@example.com";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private BudgetEntryRepository budgetEntryRepository;

    @Test
    @WithMockUser(username = EMAIL)
    void budgetCrudStatsAndSettingsPersist() throws Exception {
        BudgetSettingsDto settings = new BudgetSettingsDto();
        settings.monthlyBudget = new BigDecimal("500.00");
        mockMvc.perform(withCsrf(put("/api/budget/settings")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(settings))))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/budget/settings"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.monthlyBudget").value(500.00));

        CreateBudgetEntryRequest request = new CreateBudgetEntryRequest();
        request.amount = new BigDecimal("42.50");
        request.category = "Groceries";
        request.description = "Weekly shop";
        request.status = "APPROVED";
        request.paymentDate = Instant.now();
        String body = mockMvc.perform(withCsrf(post("/api/budget/entries")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.category").value("Groceries"))
                .andReturn().getResponse().getContentAsString();
        JsonNode created = objectMapper.readTree(body);
        UUID id = UUID.fromString(created.get("id").asText());
        assertTrue(budgetEntryRepository.findById(id).isPresent());

        mockMvc.perform(get("/api/budget/entries"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));

        mockMvc.perform(get("/api/budget/stats"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalSpent").value(42.50))
                .andExpect(jsonPath("$.monthlyBudget").value(500.00))
                .andExpect(jsonPath("$.remainingBudget").value(457.50))
                .andExpect(jsonPath("$.spentByCategory.Groceries").value(42.50));

        UpdateCategoryRequest update = new UpdateCategoryRequest();
        update.category = "Utilities";
        mockMvc.perform(withCsrf(put("/api/budget/entries/" + id + "/category")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(update))))
                .andExpect(status().isOk());
        assertEquals("Utilities", budgetEntryRepository.findById(id).orElseThrow().getCategory());

        mockMvc.perform(withCsrf(delete("/api/budget/entries/" + id)))
                .andExpect(status().isOk());
        assertTrue(budgetEntryRepository.findById(id).isEmpty());
    }

    @Test
    @WithMockUser(username = EMAIL)
    void uploadWithoutN8nReturnsConfigurationMessage() throws Exception {
        MockMultipartFile file = new MockMultipartFile(
                "files[]", "receipt.png", MediaType.IMAGE_PNG_VALUE, new byte[]{1, 2, 3});
        mockMvc.perform(withCsrf(multipart("/api/budget/upload").file(file)))
                .andExpect(status().isBadRequest())
                .andExpect(content().string("Receipt upload is not configured on the server."));
    }

    @Test
    void actuatorHealthIsUpWithoutRedis() throws Exception {
        mockMvc.perform(get("/actuator/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }

    // Real cookie + header flow. SecurityMockMvcRequestPostProcessors.csrf() would replace the
    // CsrfFilter's token repository in the shared test context and break CSRF for later test classes.
    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder request) throws Exception {
        Cookie token = mockMvc.perform(get("/user/status")).andReturn().getResponse().getCookie("XSRF-TOKEN");
        return request.cookie(token).header("X-CSRF-TOKEN", token.getValue());
    }
}
