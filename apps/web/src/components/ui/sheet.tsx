import * as React from "react";
import { XIcon } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** Ngăn trượt từ mép phải (dựng trên Radix Dialog): xem nhanh một mục mà không rời danh sách. */
export const Sheet = Primitive.Root;
export const SheetTitle = Primitive.Title;
export const SheetDescription = Primitive.Description;

export function SheetContent({ className, children, ...props }: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <Primitive.Content className={cn("fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l bg-background shadow-xl outline-none duration-200 sm:max-w-[560px] data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:animate-in data-[state=open]:slide-in-from-right", className)}
        // Đặt focus vào cả ngăn: để mặc định thì nút đầu tiên được focus và bật tooltip che tiêu đề.
        onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} {...props}>
        {children}
        <Primitive.Close className="absolute right-4 top-4 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <XIcon className="size-4" />
          <span className="sr-only">Đóng ngăn xem nhanh</span>
        </Primitive.Close>
      </Primitive.Content>
    </Primitive.Portal>
  );
}
